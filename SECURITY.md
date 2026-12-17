# Security

If you find a security problem in bambu-js, please report it privately through [GitHub's vulnerability reporting](https://github.com/AndrewLemons/bambu-js/security/advisories/new) instead of opening a public issue. You'll get a reply within a week.

A note on how this library connects: Bambu Lab printers use self-signed TLS certificates, so bambu-js doesn't verify certificates on the MQTT, FTPS, or camera connections. That's expected, and it means you should only talk to printers over a network you trust. Your access code works like a password for the printer, so keep it out of logs and source control.
