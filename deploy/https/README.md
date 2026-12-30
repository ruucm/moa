# Single-origin HTTPS deployment

Use a dedicated HTTPS hostname for the reader, team and owner. This example assumes a direct client connection to nginx (no CDN or upstream proxy) and a private, single-host Next.js service. Never forward the Node port or run a public development server.

## Prepare a release

1. Use a maintained Node.js LTS and a clean checkout. Run `npm ci`, `node --test tests/secure-*.test.mjs`, then `npm run build`. If you use `MOA_PROXIES`, set it at build and run time. Only proxy trusted services: each runs under the reader's origin. Leave it unset if not needed.
2. Store the following in a private service environment, outside the checkout, content, browse roots and public media. Restrict files to the service account. Do not put credentials in Git or command lines.
   - `MOA_PUBLIC_ORIGIN=https://moa.example.org` (no trailing slash or path)
   - `MOA_PASSWORD_HASH`: the owner's scrypt hash. Change any passwords previously submitted over HTTP.
   - `MOA_SECRET`: a **new** random signing secret, at least 32 random bytes (e.g. 64 hex characters). Changing it invalidates old sessions, not share URLs. Rotate it whenever moving to secure mode or after an incident.
   - `MOA_ADMIN_TOTP_DIR`: absolute, private directory, mode 0700.
   - `MOA_BACKEND_PORT=16001`, `MOA_CONTENT_ROOT` and a narrow `MOA_BROWSE_ROOT` as needed. Media live in the release's `public/`. Never put secrets there. Do not enable `MOA_NO_AUTH`.
3. In a private terminal, set `MOA_ADMIN_TOTP_DIR` and run `node scripts/admin-mfa.mjs init owner`, then `node scripts/admin-mfa.mjs show owner`. Scan the QR in a trusted authenticator. Repeat using each team administrator's account ID (`u_…`), including new admins. Unenrolled admins cannot log in. Never share or log the QR, seed or OTP. Protect an offline backup. To recover, verify identity at the server, stop the service, quarantine the affected account's factor directory outside the active tree, re-enroll and rotate the signing secret.
4. Start `npm run start:secure` under a service manager with the private environment. Verify the backend listens only on loopback. It requires same-origin writes: send the exact HTTPS origin in the Origin header, including for programmatic clients. The app limiter is per process; the nginx limit is shared across its workers.

## Publish and verify

- Use a public CA, automate renewal, and validate the nginx configuration before each reload. Never serve a temporary self-signed certificate to users.
- Copy both nginx files to a private directory, replace the example hostname, certificate paths and ports, and create the prefix's `tmp`, `run` and `logs` directories. Use nginx 1.20 or later with current security patches. Run `nginx -p /private/prefix/ -c /private/nginx.conf -t` before starting it. Forward only TCP 443 to the TLS listener (8443 here). Keep host and network firewalls restrictive.
- Check the certificate, that the root redirects a browser to the HTTPS login page, anonymous API requests fail, a password alone issues no admin cookie, reused codes are rejected, cross-origin writes return 403, and a guest link opens only its intended content. Verify renewal with the CA's staging service. Ensure audit logs omit raw URLs and tokens; protect, rotate and expire the logs.
- The **optional** HTTP listener on 6001 only redirects GET/HEAD requests to the same path on the fixed HTTPS origin, so links and bookmarks given out before keep working; it serves and forwards nothing. Do not switch it on until HTTPS works externally. It cannot secure the original HTTP request: the first hop still reveals the path (for a share link, its token), and an active attacker can change a redirect. Reissue sensitive links, distribute only HTTPS URLs, and close the old forwarding rule when migration is complete. Remove the entire compatibility server if unnecessary.
- An nginx reload keeps the old configuration when a `limit_req_zone` changes its key under the same name (`[emerg]` in the error log, while the reload command itself succeeds). Rename the zone, and check a response after every reload.
- Keep backups of the registry, users and links. When rolling back, use a known secure release or close forwarding. Do not restore a public dev server.
