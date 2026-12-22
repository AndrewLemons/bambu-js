/**
 * Types for the raw JSON the printer sends on `device/<serial>/report`.
 *
 * Fields vary by model and firmware, so every field is optional and unknown
 * fields are allowed. For a stable, model-agnostic view use
 * {@link PrinterStatus} instead.
 *
 * @module
 */

/** One filament slot, in an AMS unit or on the external spool holder. */
export interface RawTray {
	id?: string;
	/** Remaining filament in percent, or -1 if unknown. */
	remain?: number;
	/** Remaining filament in grams, or -1 if unknown. */
	remain_g?: number;
	/** Pressure advance. */
	k?: number;
	n?: number;
	cali_idx?: number;
	tag_uid?: string;
	tray_uuid?: string;
	tray_id_name?: string;
	/** Bambu filament preset id, e.g. `"GFA00"`. Empty for third-party spools. */
	tray_info_idx?: string;
	/** Material, e.g. `"PLA"`. Empty when the slot is empty. */
	tray_type?: string;
	tray_sub_brands?: string;
	/** Color as 8 hex digits, `RRGGBBAA`. `"00000000"` means unknown or empty. */
	tray_color?: string;
	tray_weight?: string;
	tray_diameter?: string;
	tray_temp?: string;
	tray_time?: string;
	bed_temp_type?: string;
	bed_temp?: string;
	nozzle_temp_max?: string;
	nozzle_temp_min?: string;
	xcam_info?: string;
	ctype?: number;
	/** Extra colors for multi-color filament. */
	cols?: string[];
	state?: number;
	total_len?: number;
	drying_temp?: string;
	drying_time?: string;
	[key: string]: unknown;
}

/** The drying program an AMS is running. Fields are -1 when it isn't. */
export interface RawDrySetting {
	dry_filament?: string;
	/** In °C. */
	dry_temperature?: number;
	/** In hours. */
	dry_duration?: number;
}

/** One climate zone of the AMS built into the H3C and P3C. */
export interface RawAmsZone {
	zone_id?: number;
	/** Slots in this zone, starting at 0. */
	zone_slots?: number[];
	humidity?: string;
	humidity_raw?: string;
	temp?: string;
	info?: string;
	dry_time?: number;
	dry_setting?: RawDrySetting;
	dry_sf_reason?: number[];
	[key: string]: unknown;
}

/** One AMS unit. */
export interface RawAmsUnit {
	/**
	 * Unit id as a string. 0-3 are four-slot units, 16 is the A2L's AMS Lite,
	 * 32 and 33 are the AMS built into the H3C and P3C, and 128-135 are AMS HT
	 * units.
	 */
	id?: string;
	/** Humidity level, `"1"` (wet) to `"5"` (dry). */
	humidity?: string;
	/** Relative humidity in percent, on newer firmware. */
	humidity_raw?: string;
	temp?: string;
	/**
	 * Packed hex word. Bits 0-3 are the AMS type, bits 4-7 the drying phase,
	 * and bits 8-11 the nozzle it feeds (0 = right/main, 1 = left).
	 */
	info?: string;
	/** Minutes of drying left. */
	dry_time?: number;
	dry_setting?: RawDrySetting;
	/** Codes for what stops drying from starting now. */
	dry_sf_reason?: number[];
	zone_info?: RawAmsZone[];
	tray?: RawTray[];
	[key: string]: unknown;
}

export interface RawAms {
	ams?: RawAmsUnit[];
	ams_exist_bits?: string;
	tray_exist_bits?: string;
	tray_is_bbl_bits?: string;
	tray_read_done_bits?: string;
	tray_reading_bits?: string;
	/** Target tray id as a string. */
	tray_tar?: string;
	/**
	 * Loaded tray id as a string; `"255"` means none. On dual-nozzle printers
	 * it leaves out the unit, so use {@link RawExtruder.snow} there.
	 */
	tray_now?: string;
	tray_pre?: string;
	version?: number;
	insert_flag?: boolean;
	power_on_flag?: boolean;
	[key: string]: unknown;
}

/** A Health Management System alert. */
export interface RawHms {
	attr: number;
	code: number;
	action?: number;
	timestamp?: number;
	[key: string]: unknown;
}

/** Per-extruder data reported by dual-nozzle and H-series printers. */
export interface RawExtruder {
	id?: number;
	/**
	 * Packed temperatures: the low 16 bits are the current temperature and the
	 * high 16 bits the target.
	 */
	temp?: number;
	/** Bit 1 is set while the extruder's sensor sees filament. */
	info?: number;
	stat?: number;
	hnow?: number;
	hpre?: number;
	htar?: number;
	/** Loaded tray as `(unit << 8) | slot`. A slot of 255 means none. */
	snow?: number;
	spre?: number;
	star?: number;
	[key: string]: unknown;
}

export interface RawNozzleInfo {
	/** 0 and 1 are on the toolhead; 16 and up are in the hotend rack. */
	id?: number;
	diameter?: number;
	/**
	 * Code such as `"HS01"`: `H` for hotend, a flow letter, then two digits
	 * for the material.
	 */
	type?: string;
	stat?: number;
	wear?: number;
	/** Highest rated temperature in °C. */
	tm?: number;
	sn?: string;
	/** Filament last printed with it. */
	fila_id?: string;
	color_m?: string;
	/** Slot in the hotend rack, starting at 0, on the H3C and P3C. */
	addr_id?: number;
	/** Packed temperatures, as in {@link RawExtruder.temp}. */
	temp?: number;
	/** Printing time in seconds. */
	p_t?: number;
	/** Number of swaps. */
	c_t?: number;
	/** Tray that feeds it, as in {@link RawExtruder.snow}. */
	snow?: number;
	[key: string]: unknown;
}

/** The `device` block sent by H-series, X2D, and P2S printers. */
export interface RawDevice {
	extruder?: { info?: RawExtruder[]; state?: number; [key: string]: unknown };
	nozzle?: {
		info?: RawNozzleInfo[];
		tar_id?: number;
		exist?: number;
		state?: number;
		[key: string]: unknown;
	};
	bed?: { info?: { temp?: number }; state?: number; [key: string]: unknown };
	ctc?: { info?: { temp?: number }; state?: number; [key: string]: unknown };
	bed_temp?: number;
	cham_temp?: number;
	airduct?: {
		modeCur?: number;
		modeList?: { modeId: number; ctrl?: number[]; off?: number[] }[];
		/** Fans by part id, with their speed in percent. */
		parts?: { id: number; func?: number; state?: number }[];
		[key: string]: unknown;
	};
	/** The hotend rack. */
	holder?: { pos?: number; stat?: number; [key: string]: unknown } | null;
	/** A laser or cutter attached to the toolhead. */
	ext_tool?: { mount?: number; type?: string; [key: string]: unknown };
	/** Air purifier. */
	aps?: { gear?: number; pm?: number; rpm?: number; [key: string]: unknown };
	/** Storage sizes in KB, as strings. */
	storage?: { name: string; total?: string; used?: string }[];
	[key: string]: unknown;
}

/**
 * The `print` object of a status report. On P1, A1, and some newer models
 * each message carries only the fields that changed; {@link BambuPrinter}
 * merges them so `printer.raw` is always the full picture.
 */
export interface PrintReport {
	/** `"push_status"` for telemetry; anything else is a reply to a command. */
	command?: string;
	sequence_id?: string;
	msg?: number;
	/** Present on command replies: `"success"` or `"fail"`. */
	result?: string;
	reason?: string;

	/** `IDLE`, `PREPARE`, `SLICING`, `RUNNING`, `PAUSE`, `FINISH`, `FAILED`, or `OFFLINE`. */
	gcode_state?: string;
	/** Progress in percent. */
	mc_percent?: number;
	/** Remaining time in minutes. */
	mc_remaining_time?: number;
	mc_print_stage?: string;
	mc_print_sub_stage?: number;
	mc_print_line_number?: string;
	layer_num?: number;
	total_layer_num?: number;
	/** Current stage id; see {@link stageName}. */
	stg_cur?: number;
	/** Stages the job goes through. */
	stg?: number[];
	/** On newer firmware, `_id` replaces `stg_cur`. */
	stage?: { _id?: number; [key: string]: unknown };
	/** Where the job came from: `"cloud"`, `"local"`, `"system"`, or `"idle"`. */
	print_type?: string;
	print_error?: number;
	subtask_name?: string;
	gcode_file?: string;
	gcode_file_prepare_percent?: string;
	project_id?: string;
	profile_id?: string;
	task_id?: string;
	subtask_id?: string;
	queue_number?: number;
	queue_total?: number;
	queue_est?: number;
	queue_sts?: number;
	/** Ids of skipped objects. */
	s_obj?: number[];
	/** Start time in seconds since 1970, as a string on some firmware. */
	gcode_start_time?: string | number;
	/** Plate number inside the 3MF. */
	plate_idx?: number;
	/** The tray for each slicer filament as `(unit << 8) | slot`; 65535 if unused. */
	mapping?: number[];

	nozzle_temper?: number;
	nozzle_target_temper?: number;
	bed_temper?: number;
	bed_target_temper?: number;
	chamber_temper?: number;
	nozzle_diameter?: string;
	nozzle_type?: string;

	/** Fan speeds on a 0-15 scale, as strings. */
	cooling_fan_speed?: string;
	big_fan1_speed?: string;
	big_fan2_speed?: string;
	heatbreak_fan_speed?: string;
	fan_gear?: number;

	/** Speed level: 1 silent, 2 standard, 3 sport, 4 ludicrous. */
	spd_lvl?: number;
	/** Speed as a percentage of standard. */
	spd_mag?: number;

	/** Signal strength, e.g. `"-45dBm"`. */
	wifi_signal?: string;
	/** Whether storage (SD card or USB drive) is mounted. */
	sdcard?: boolean;
	/** Packed flags: homed axes, storage, and settings on older firmware. */
	home_flag?: number;
	/** Bit 0 is set while the extruder's sensor sees filament. */
	hw_switch_state?: number;
	/** Settings, as a packed hex word. */
	cfg?: string;
	/** Supported features, as packed hex words. */
	fun?: string;
	fun2?: string;
	flag3?: number;
	/** Storage and accessories, as a packed hex word. */
	aux?: string;
	/** Door and cover sensors, as a packed hex word. */
	stat?: string;
	/** What the AMS is doing in the high byte, and the step in the low byte. */
	ams_status?: number;
	ams_rfid_status?: number;
	lifecycle?: string;

	ams?: RawAms;
	/** External spool on older single-nozzle firmware. */
	vt_tray?: RawTray;
	/** External spools on dual-nozzle and newer firmware: id 254 left, 255 right. */
	vir_slot?: RawTray[];
	hms?: RawHms[];
	lights_report?: { node: string; mode: string }[];
	ipcam?: {
		ipcam_dev?: string;
		ipcam_record?: string;
		timelapse?: string;
		resolution?: string;
		/** Camera ids: 4 is the main camera, 5 the birdseye camera. */
		current_liveview?: number;
		support_liveview_cams?: number[];
		/** LAN RTSPS URL, or `"disable"` when LAN liveview is off. */
		rtsp_url?: string;
		[key: string]: unknown;
	};
	upload?: {
		status?: string;
		progress?: number;
		message?: string;
		[key: string]: unknown;
	};
	upgrade_state?: {
		status?: string;
		progress?: string;
		message?: string;
		/** 1 when an update is available, 2 when not. */
		new_version_state?: number;
		ota_new_version_number?: string;
		new_ver_list?: { name?: string; cur_ver?: string; new_ver?: string }[];
		[key: string]: unknown;
	};
	online?: { ahb?: boolean; rfid?: boolean; version?: number };
	net?: { conf?: number; info?: { ip: number; mask: number }[] };
	xcam?: Record<string, unknown>;
	device?: RawDevice;

	[key: string]: unknown;
}

/** One firmware module from a `get_version` reply. */
export interface RawVersionModule {
	name: string;
	sw_ver?: string;
	hw_ver?: string;
	sn?: string;
	product_name?: string;
	[key: string]: unknown;
}

/**
 * Any message published on the report topic. Status lives under `print`;
 * replies to `system`, `info`, and other commands arrive under their own key.
 */
export interface ReportMessage {
	print?: PrintReport;
	info?: {
		command?: string;
		sequence_id?: string;
		result?: string;
		module?: RawVersionModule[];
		[key: string]: unknown;
	};
	system?: Record<string, unknown>;
	[key: string]: unknown;
}
