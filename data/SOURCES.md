# Data sources

Dates in `eol.json` were copied from [endoflife.date](https://endoflife.date) on 2026-11-15 (Pacific). The app does not fetch them at runtime.

| Product in the table | endoflife.date page | API used |
|---|---|---|
| Debian | https://endoflife.date/debian | https://endoflife.date/api/debian.json |
| Ubuntu LTS | https://endoflife.date/ubuntu | https://endoflife.date/api/ubuntu.json |
| Proxmox VE | https://endoflife.date/proxmox-ve | https://endoflife.date/api/proxmox-ve.json |
| TrueNAS (SCALE trains) | https://endoflife.date/truenas | https://endoflife.date/api/truenas.json |
| Windows Server | https://endoflife.date/windows-server | https://endoflife.date/api/windows-server.json |

Raspberry Pi OS is not a separate endoflife.date product. It follows the Debian release of the same codename (Bullseye 11, Bookworm 12, Trixie 13), so those rows reuse the Debian `eol` dates above.

Pi-hole / FTL is not listed on endoflife.date. The table only tracks major versions: v6 is the current major after the February 2025 Pi-hole 6 release notes (https://pi-hole.net); v5 and earlier are marked as a previous major and flagged in the tracker. There is no official EOL date on endoflife.date to cite.
