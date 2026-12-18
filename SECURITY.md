# Security policy

## Reporting a vulnerability

Please report security problems privately through [GitHub's vulnerability reporting](https://github.com/AndrewLemons/bambu-js/security/advisories/new), not in a public issue. You'll get a reply within a week.

Only the latest major version gets security fixes.

## How bambu-js connects

Bambu Lab printers use self-signed TLS certificates, so bambu-js doesn't verify certificates on the MQTT, FTPS, or camera connections. Anyone on the same network could impersonate a printer, so only connect to printers on a network you trust. This is how the printers work, not a bug to report.

The access code works like a password for the printer. Keep it out of logs and source control. On X1, H2, P2S, and X2D printers, the camera passes the access code to ffmpeg on the command line, where other users on the same machine can see it in the process list.
