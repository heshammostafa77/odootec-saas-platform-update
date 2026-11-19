"""Print '<repo> <tag> <tag> ...' for every repository in the HMLAB registry.

Usage: python3 -I registry_tags.py <docker-config.json>. Reads the pull credential from the
docker config file and never prints it.
"""
import base64
import json
import sys
import urllib.request

HOST = "registry.dev.odootec.com"


def main(path):
    with open(path) as handle:
        auths = json.load(handle)["auths"]
    auth = auths.get(HOST) or auths.get("https://" + HOST)
    token = auth.get("auth") or base64.b64encode(
        (auth["username"] + ":" + auth["password"]).encode()).decode()

    def get(route):
        request = urllib.request.Request("https://" + HOST + route,
                                         headers={"Authorization": "Basic " + token})
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.load(response)

    for repo in get("/v2/_catalog?n=1000")["repositories"]:
        tags = get("/v2/%s/tags/list" % repo).get("tags") or []
        print(repo, " ".join(tags))


if __name__ == "__main__":
    main(sys.argv[1])
