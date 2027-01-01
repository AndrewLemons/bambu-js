# Changelog

## [4.1.1](https://github.com/AndrewLemons/bambu-js/compare/v4.1.0...v4.1.1) (2027-01-01)


### Bug Fixes

* **deps:** bump basic-ftp from 5.0.5 to 6.2.8 ([#34](https://github.com/AndrewLemons/bambu-js/issues/34)) ([3936acd](https://github.com/AndrewLemons/bambu-js/commit/3936acdb0ecb2354b1a8a8b686bdc5bb74bd7c7a))
* **deps:** bump mqtt from 5.13.3 to 5.18.1 ([#36](https://github.com/AndrewLemons/bambu-js/issues/36)) ([7453f11](https://github.com/AndrewLemons/bambu-js/commit/7453f11c8365b0827904704aa9d031670bc16f9c))
* **hms:** update the HMS message catalog ([#31](https://github.com/AndrewLemons/bambu-js/issues/31)) ([46f2428](https://github.com/AndrewLemons/bambu-js/commit/46f24289ff46c732e0128354834bfbecc999fe9b))

## [4.1.0](https://github.com/AndrewLemons/bambu-js/compare/v4.0.0...v4.1.0) (2026-12-22)


### Features

* add the status fields, controls, and models ha-bambulab supports ([#29](https://github.com/AndrewLemons/bambu-js/issues/29)) ([266ab4f](https://github.com/AndrewLemons/bambu-js/commit/266ab4fc62dbb98e1af9a0ba50a112887b74c14a))


### Bug Fixes

* **hms:** update the HMS message catalog ([#28](https://github.com/AndrewLemons/bambu-js/issues/28)) ([c0e1ca2](https://github.com/AndrewLemons/bambu-js/commit/c0e1ca2bbf9b793d0daa1df726c0d38ebcb3ec3e))

## [4.0.0](https://github.com/AndrewLemons/bambu-js/compare/v3.0.1...v4.0.0) (2026-12-18)


### ⚠ BREAKING CHANGES

* PrinterController, FileController, CameraController, and the per-model command namespaces (P1SCommands, H2DCommands) are gone. Use `new BambuPrinter({ host, serial, accessCode })` and its methods, or the `commands` builders with `printer.publish()`. The `report` event now carries every raw message; use the `status` event for merged state.

### Features

* **cli:** add a bambu-js command for discovery, status, watching, and snapshots ([6bf8821](https://github.com/AndrewLemons/bambu-js/commit/6bf8821a49e1d5b8877c87220c4dac465a6a5e12))
* **hms:** generate the HMS catalog from Bambu Lab's public source ([40be37f](https://github.com/AndrewLemons/bambu-js/commit/40be37fa4ab78fcdec220cf68a753a09bd6f8a3a))
* rewrite the library around a single BambuPrinter client ([fb8f017](https://github.com/AndrewLemons/bambu-js/commit/fb8f017abff5a0ac5e7e3a74eab7ffdbdbd18fcd))


### Bug Fixes

* keep disconnect() final and handle throwing waitFor predicates ([#26](https://github.com/AndrewLemons/bambu-js/issues/26)) ([3892a94](https://github.com/AndrewLemons/bambu-js/commit/3892a94e5c08094f0d8282c5747e0aa57f880cf4))


### Documentation

* add contributing guide, security policy, and issue templates ([215061c](https://github.com/AndrewLemons/bambu-js/commit/215061cc4c932818198f4b002ad7ffe632ddefac))
* add runnable examples for status, printing, camera, and discovery ([460d063](https://github.com/AndrewLemons/bambu-js/commit/460d063d24d245c070486a320eb9f91373ff696d))
* rewrite the README and add guides ([df770ac](https://github.com/AndrewLemons/bambu-js/commit/df770aca96e58f84395377fc8caf015b77f389c4))
* tighten the docs and add community files ([#23](https://github.com/AndrewLemons/bambu-js/issues/23)) ([a72f132](https://github.com/AndrewLemons/bambu-js/commit/a72f1328fb38f86ecd9c5b9beff6de8ecc3e7cd1))
