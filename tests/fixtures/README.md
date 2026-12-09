# Installed script fixture

`installed-pedestrian.txt` is the reviewed, credential-free script exported from
script 1 on 2026-12-04. SHA-256:
`ab2516c2d2af8f2bad95d799bf0d88c0ad8eebeed9cb60fe30635bcec118e664`.
It is test input, not an installer. The replacement cancellation-aware script is `device/smart-gate.js`; the VM
tests execute that file plus the v2 bridge with Shelly APIs and a fake clock.
This exported fixture remains the historical baseline; this does not emulate firmware networking
or authentication. Raw device metadata and private configuration remain ignored.
