# Store sign-up verification (security finding L5)

Sign-up used to answer "An account already uses this email", so anyone could check whether an
address was a customer. Password reset already hid this.

## Flow

1. `POST /api/accounts` validates the form, always hashes the password and always answers
   `202 {"status":"verify"}` without a session.
   - New address: the details (company, name, Odoo address, password hash) are stored in
     `pending_signups` under a random token, and a **Confirm your OdooTec Store account** email
     links to `/verify-email#<token>`. The link is valid for 24 hours.
   - Existing account: nothing is stored or changed. The owner gets at most one
     **Someone tried to create an OdooTec Store account with your email** notice per hour,
     with links to reset the password or sign in.
2. `/verify-email` posts the token to `POST /api/accounts/verify`, which creates the account
   from that submission's details, removes every other pending sign-up for the address and
   signs in. It then continues to the order page if sign-up started there.

No unverified account ever exists, so a stranger cannot pre-claim an address: only the
submission whose link is opened becomes the account, and its password is the one the inbox
owner typed. Existing accounts and sign-in are unchanged.

The worker mails a verification link only while it is still usable and clears tokens from
the job queue after handling them. The Odoo address check on the sign-up form still says
whether an address is taken; that is by design.

## Rollout notes

The schema adds `pending_signups` and extends the `jobs` kind check with `verify` and
`exists`. The schema hook applies both on the Store upgrade; take an on-demand CNPG backup
first. Sign-up needs working outgoing email (`smtpSecret` on the worker).
