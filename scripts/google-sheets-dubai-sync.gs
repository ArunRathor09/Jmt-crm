function disableDubaiLeadSync() {
  const handlers = new Set(["onDubaiSheetEdit", "syncChangedDubaiLeads"]);
  const triggers = ScriptApp.getProjectTriggers();
  let removedTriggers = 0;

  triggers.forEach((trigger) => {
    if (!handlers.has(trigger.getHandlerFunction())) return;
    ScriptApp.deleteTrigger(trigger);
    removedTriggers += 1;
  });

  const properties = PropertiesService.getScriptProperties();
  ["JMT_CRM_WEBHOOK_URL", "JMT_CRM_WEBHOOK_SECRET"].forEach((key) =>
    properties.deleteProperty(key),
  );
  properties.getKeys().forEach((key) => {
    if (key === "JMT_CRM_LAST_SKIPPED_ROWS" || key.startsWith("JMT_CRM_LAST_SKIPPED_ROWS_")) {
      properties.deleteProperty(key);
    }
  });

  console.log(`Google Sheets lead sync disabled. Removed ${removedTriggers} trigger(s).`);
}
