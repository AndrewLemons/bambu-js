/**
 * Talk to Bambu Lab 3D printers over your local network.
 *
 * Start with {@link BambuPrinter}. Use {@link discoverPrinters} to find
 * printers, and the {@link commands} builders for anything the printer class
 * doesn't wrap.
 *
 * @packageDocumentation
 */

export type {
	CameraClientOptions,
	CameraFrame,
	FrameOptions,
	SnapshotOptions,
} from "./camera";
export { CameraClient } from "./camera";
export type {
	BedType,
	Command,
	FanName,
	FlashOptions,
	PrintOptions,
	TrayFilament,
} from "./commands";
export * as commands from "./commands";
export type { DiscoveredPrinter, DiscoveryOptions } from "./discovery";
export { discoverPrinters, parseAnnouncement } from "./discovery";
export type { BambuErrorCode } from "./errors";
export {
	BambuError,
	CameraError,
	CommandError,
	ConnectionError,
	FileTransferError,
	TimeoutError,
} from "./errors";
export { filamentColorName, filamentName } from "./filaments";
export type {
	FileClientOptions,
	FileEntry,
	TransferOptions,
	TransferProgress,
	UploadSource,
} from "./files";
export { FileClient } from "./files";
export type { HmsAlert, HmsSeverity } from "./hms";
export {
	decodeHms,
	describeHms,
	describePrintError,
	formatHmsCode,
	formatPrintError,
	HMS_CATALOG_VERSION,
} from "./hms";
export type {
	CameraTransport,
	LightNode,
	ModelInfo,
	PrinterModel,
	PrinterSeries,
} from "./models";
export {
	findModel,
	isPrinterModel,
	modelFromSerial,
	models,
	supportedModels,
} from "./models";
export type {
	BambuPrinterOptions,
	PrinterEvents,
	WaitOptions,
} from "./printer";
export { BambuPrinter } from "./printer";
export { isStatusReport, mergeReport } from "./state/merge";
export type * from "./state/report";
export { STAGE_NAMES, stageName } from "./state/stages";
export type {
	AmsStatus,
	AmsType,
	AmsUnitStatus,
	FanStatus,
	JobStatus,
	LightMode,
	NozzleStatus,
	PrinterStatus,
	PrintState,
	SpeedLevel,
	StageStatus,
	Temperature,
	TrayStatus,
} from "./state/status";
export { parseStatus } from "./state/status";
