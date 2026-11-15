"""Run inside a disposable pod with requests and access to the two Odoo pods."""

import hashlib
import re
import sys

import requests

first, second, attachment_id = sys.argv[1:]
expected = b"hmlab-shared-attachment-v1"


def rpc(base, path, params, cookies=None):
    response = requests.post(
        base + path,
        json={"jsonrpc": "2.0", "method": "call", "params": params, "id": 1},
        cookies=cookies,
        timeout=20,
    )
    response.raise_for_status()
    data = response.json()
    if "error" in data:
        raise RuntimeError(data["error"].get("data", {}).get("name", "Odoo RPC failed"))
    return response, data["result"]


response, login = rpc(first, "/web/session/authenticate", {
    "db": "odoo_shared", "login": "admin", "password": "admin",
})
assert login["uid"], "Expected an authenticated Odoo session."
session = response.cookies.get("session_id")
assert session, "Odoo did not return its session cookie."
cookies = {"session_id": session}
_, remote = rpc(second, "/web/session/get_session_info", {}, cookies)
assert remote["uid"] == login["uid"], "The second pod did not recover the login."
print("Authenticated on pod A and reused the session on pod B.")

for base in (first, second):
    result = requests.get(base + "/web/content/" + attachment_id, cookies=cookies, timeout=20)
    result.raise_for_status()
    assert result.content == expected, "Attachment bytes differ."
print("Both pods served the same attachment, SHA256 " + hashlib.sha256(expected).hexdigest())

login_page = requests.get(first + "/web/login?db=odoo_shared", timeout=30)
login_page.raise_for_status()
assets = re.findall(r'''["'](/web/assets/[^"']+\.(?:css|js))["']''', login_page.text)
assert any(asset.endswith(".css") for asset in assets) and any(asset.endswith(".js") for asset in assets)
for extension in (".css", ".js"):
    asset = next(asset for asset in assets if asset.endswith(extension))
    for base in (first, second):
        result = requests.get(base + asset, timeout=60, allow_redirects=False)
        assert result.status_code == 200 and result.content, (extension, result.status_code)
print("Both pods served database-backed CSS and JavaScript without redirects.")
