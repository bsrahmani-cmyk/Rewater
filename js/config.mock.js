/* Central mock configuration for REWATER v3. Replace mock values here when hardware decisions are validated. */
const MOCK_CONFIG = Object.freeze({
  readingIntervalSec:2, commandTimeoutSec:10, disconnectDelaySec:120, wakeGraceSec:120,
  sleepLevelPct:5, wakeLevelPct:15, sleepCheckInMin:60, batchVolumeL:100,
  rejectConsecutiveReadings:3, releaseConsecutiveReadings:5, retryLimit:3,
  tdsFactor:0.5, turbidityVeryHighNTU:10, conductivityVeryHigh:4200,
  labValidityDays:30, batteryLowPct:20, batteryCriticalPct:10,
  tankFullPct:95, tankLowPct:10, resinWarnPct:20, labGradeTdsPpm:5,
  resinReplaceTdsPpm:10, cloggingFlowPct:50, cloggingSec:60,
  consumableDuePct:10, autonomyDaysAtFull:14, tankFullStopPct:95
});
