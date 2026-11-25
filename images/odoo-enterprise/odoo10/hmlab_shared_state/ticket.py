# -*- coding: utf-8 -*-
"""Validate the portal assertion (Python 2.7 port of hmlab_shared_state/ticket.py)."""
import base64
import binascii
import hashlib
import hmac
import json
import re

PART = re.compile(r"[A-Za-z0-9_-]+\Z")
SUBJECT = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\Z")
NONCE = re.compile(r"[A-Za-z0-9_-]{43}\Z")
PURPOSES = ("odoo-connect-v2", "odoo-connect-v3")


def _text(value):
    return isinstance(value, basestring)  # noqa: F821 (Python 2)


def validate_ticket(ticket, key, host, database, now):
    if not _text(ticket) or not key or not host or not database or len(ticket) > 2048:
        raise ValueError("Invalid Connect ticket")
    ticket = ticket.encode("ascii", "replace") if isinstance(ticket, unicode) else ticket  # noqa: F821
    parts = ticket.split(".")
    if len(parts) != 2 or not all(PART.match(part) for part in parts):
        raise ValueError("Invalid Connect ticket")
    encoded, signature = parts
    expected = base64.urlsafe_b64encode(hmac.new(key.encode("utf-8"), encoded, hashlib.sha256).digest()).rstrip("=")
    if not hmac.compare_digest(signature, expected):
        raise ValueError("Invalid Connect signature")
    try:
        claims = json.loads(base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)))
    except (ValueError, TypeError, binascii.Error, UnicodeDecodeError):
        raise ValueError("Invalid Connect payload")
    if (not isinstance(claims, dict) or claims.get("purpose") not in PURPOSES
            or claims.get("aud") != host or claims.get("db") != database
            or not _text(claims.get("sub")) or not SUBJECT.match(claims["sub"])
            or type(claims.get("exp")) not in (int, long)  # noqa: F821
            or not now <= claims["exp"] <= now + 35
            or not _text(claims.get("nonce")) or not NONCE.match(claims["nonce"])):
        raise ValueError("Invalid or expired Connect claims")
    # v2 signs in as the administrator; v3 (Connect as) names the Odoo user id.
    user = claims.get("user")
    if claims["purpose"] == "odoo-connect-v3":
        if type(user) not in (int, long) or isinstance(user, bool) or not 0 < user < 2 ** 31:  # noqa: F821
            raise ValueError("Invalid Connect user")
    elif "user" in claims:
        raise ValueError("Invalid Connect user")
    return claims


def ticket_user(claims):
    """The Odoo user id a ticket names, or None for the administrator."""
    return claims.get("user") if claims.get("purpose") == "odoo-connect-v3" else None
