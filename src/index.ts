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
	AmsControlAction,
	BedType,
	CalibrationSteps,
	Command,
	DryingOptions,
	FanName,
	FilamentChangeTemperatures,
	FlashOptions,
	Move,
	PrintOptions,
	SettingsUpdate,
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
export type { HmsAlert, HmsComponent, HmsSeverity } from "./hms";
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
	CurrentPlate,
	PrinterEvents,
	WaitOptions,
} from "./printer";
export { BambuPrinter } from "./printer";
export type {
	Project,
	ProjectFilament,
	ProjectObject,
	ProjectPlate,
} from "./project";
export { readProject } from "./project";
export type {
	AmsActivity,
	AmsStatus,
	AmsType,
	AmsUnitStatus,
	AmsZoneStatus,
	DryingBlocker,
	DryingStatus,
	TrayStatus,
} from "./state/ams";
export { isStatusReport, mergeReport } from "./state/merge";
export type {
	HotendRackStatus,
	HotendStatus,
	NozzleFlow,
	NozzleStatus,
	Temperature,
} from "./state/nozzles";
export type * from "./state/report";
export type {
	DetectorLevel,
	DoorOpenAction,
	PrinterSettings,
} from "./state/settings";
export { STAGE_NAMES, stageName } from "./state/stages";
export type {
	AirDuctMode,
	AirDuctStatus,
	AirPurifierGear,
	AirPurifierStatus,
	Attachment,
	CameraName,
	FanStatus,
	FirmwareStatus,
	JobStatus,
	LightMode,
	PrinterStatus,
	PrintState,
	SpeedLevel,
	StageStatus,
	StorageStatus,
} from "./state/status";
export { parseStatus } from "./state/status";
export type { TrayLocation } from "./state/trays";
export { trayId, trayLocation } from "./state/trays";
