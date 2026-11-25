"""Validate the portal assertion; no administrator password is read here."""
import base64
import binascii
import hashlib
import hmac
import json
import re

PURPOSES = ("odoo-connect-v2", "odoo-connect-v3")


def validate_ticket(ticket, key, host, database, now):
    if not isinstance(ticket, str) or not key or not host or not database or len(ticket) > 2048:
        raise ValueError("Invalid Connect ticket")
    parts = ticket.split(".")
    if len(parts) != 2 or not all(re.fullmatch(r"[A-Za-z0-9_-]+", part) for part in parts):
        raise ValueError("Invalid Connect ticket")
    encoded, signature = parts
    expected = base64.urlsafe_b64encode(hmac.new(key.encode(), encoded.encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
    if not hmac.compare_digest(signature, expected):
        raise ValueError("Invalid Connect signature")
    try:
        claims = json.loads(base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)))
    except (ValueError, binascii.Error, UnicodeDecodeError) as error:
        raise ValueError("Invalid Connect payload") from error
    if (not isinstance(claims, dict) or claims.get("purpose") not in PURPOSES
        or claims.get("aud") != host or claims.get("db") != database
        or not isinstance(claims.get("sub"), str)
        or not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?", claims["sub"])
        or type(claims.get("exp")) is not int or not now <= claims["exp"] <= now + 35
        or not isinstance(claims.get("nonce"), str)
        or not re.fullmatch(r"[A-Za-z0-9_-]{43}", claims["nonce"])):
        raise ValueError("Invalid or expired Connect claims")
    # v2 signs in as the administrator; v3 (Connect as) names the Odoo user id. An older module
    # refuses v3, so a Connect as ticket can never silently become an administrator session.
    user = claims.get("user")
    if claims["purpose"] == "odoo-connect-v3":
        if type(user) is not int or not 0 < user < 2 ** 31:
            raise ValueError("Invalid Connect user")
    elif "user" in claims:
        raise ValueError("Invalid Connect user")
    return claims


def ticket_user(claims):
    """The Odoo user id a ticket names, or None for the administrator."""
    return claims.get("user") if claims.get("purpose") == "odoo-connect-v3" else None
