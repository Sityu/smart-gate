# Shelly device script

The installed smartGate script has not been exported yet. Appendix A of the
project handoff is a reconstruction, not a verified device backup.

Before device changes in M2, retrieve the installed script and relay configuration
using authenticated, read-only local RPC. Review the export for credentials and
personal data before saving the script here as `smartGate.js`; this repository is
public. Do not copy passwords or complete device configuration into Git.

Preserve local control and the device-local pedestrian timer. M1 does not contact
or change the Shelly, and has no relay-control routes.
