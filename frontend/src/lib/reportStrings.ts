// The report's own strings (doc/gui/report.md, "Language and formats"). The
// document has its own language, independent of the app's; these are the
// app's first translated strings. A value and its unit are joined by a
// no-break space (U+00A0), and so is the French colon.

export type ReportLang = 'en' | 'fr' | 'es' | 'de'

/** The languages of the picker, in its order. */
export const REPORT_LANGS: ReportLang[] = ['en', 'fr', 'es', 'de']

/** The name of each language, in that language, for the picker. */
export const REPORT_LANG_NAMES: Record<ReportLang, string> = {
  en: 'English',
  fr: 'Français',
  es: 'Español',
  de: 'Deutsch',
}

const NB = ' '

const en = {
  workToDo: 'Work to do',
  lastInterventions: 'Last interventions',
  asOf: 'As of {date}',
  hourMeter: 'Hour-meter {hours}',
  hourMeterTotal: 'Hour-meter {hours} · total {total}',
  meterReplaced: 'Hour-meter replaced on {date} ({old} → {new})',
  decommissionedOn: 'Decommissioned on {date}',
  colNumber: 'No.',
  colTask: 'Task',
  colOverdue: 'Overdue',
  colOverdueSub: 'and last known date',
  colHours: 'Hour-meter',
  colTotalHours: 'Total hours',
  colHoursSub: 'at last intervention',
  colDoneBy: 'Done by',
  colLocation: 'Location',
  colLocationSub: 'of last intervention',
  dateUnknown: 'Date unknown',
  neverLogged: 'never logged',
  unknown: 'unknown',
  daysLate: `{n}${NB}d`,
  hoursLate: `{n}${NB}h`,
  dueInDays: `in {n}${NB}d`,
  dueInHours: `in {n}${NB}h`,
  dueToday: 'today',
  dueNow: 'now',
  noExpiryDate: 'no expiry date',
  readingUnknown: 'Reading unknown',
  noTaskSelected: 'No task selected.',
  noteOverdue: 'Overdue: days (or hours) past the task\'s due date.',
  noteHours: 'Hour-meter: reading at the task\'s last intervention.',
  noteTotalHours: `Total hours: at the task's last intervention, across every hour-meter.`,
  noteUnknown: 'Date unknown: no intervention logged for the task.',
  noteReading: 'Reading unknown: the hour-meter has no reading yet.',
  noteLocation: 'Location: where the last intervention was done.',
}

/** Every string the document uses. */
export type ReportKey = keyof typeof en

const fr: Record<ReportKey, string> = {
  workToDo: 'Travaux à effectuer',
  lastInterventions: 'Dernières interventions',
  asOf: 'État au {date}',
  hourMeter: 'Compteur {hours}',
  hourMeterTotal: 'Compteur {hours} · total {total}',
  meterReplaced: 'Compteur remplacé le {date} ({old} → {new})',
  decommissionedOn: 'Hors service depuis le {date}',
  colNumber: 'N°',
  colTask: 'Tâche',
  colOverdue: 'Retard',
  colOverdueSub: 'et dernière date connue',
  colHours: 'Compteur',
  colTotalHours: 'Heures totales',
  colHoursSub: 'à la dernière intervention',
  colDoneBy: 'Travaux faits par',
  colLocation: 'Lieu',
  colLocationSub: 'de la dernière intervention',
  dateUnknown: 'Date inconnue',
  neverLogged: 'jamais enregistrée',
  unknown: 'inconnu',
  daysLate: `{n}${NB}j`,
  hoursLate: `{n}${NB}h`,
  dueInDays: `dans {n}${NB}j`,
  dueInHours: `dans {n}${NB}h`,
  dueToday: 'aujourd\'hui',
  dueNow: 'maintenant',
  noExpiryDate: 'pas de date d\'expiration',
  readingUnknown: 'Relevé inconnu',
  noTaskSelected: 'Aucune tâche sélectionnée.',
  noteOverdue: `Retard${NB}: jours (ou heures) écoulés depuis l'échéance de la tâche.`,
  noteHours: `Compteur${NB}: relevé à la dernière intervention de la tâche.`,
  noteTotalHours: `Heures totales${NB}: à la dernière intervention de la tâche, tous compteurs confondus.`,
  noteUnknown: `Date inconnue${NB}: aucune intervention enregistrée pour la tâche.`,
  noteReading: `Relevé inconnu${NB}: le compteur n'a pas encore de relevé.`,
  noteLocation: `Lieu${NB}: endroit de la dernière intervention.`,
}

const es: Record<ReportKey, string> = {
  workToDo: 'Trabajos a realizar',
  lastInterventions: 'Últimas intervenciones',
  asOf: 'Situación al {date}',
  hourMeter: 'Horómetro {hours}',
  hourMeterTotal: 'Horómetro {hours} · total {total}',
  meterReplaced: 'Horómetro reemplazado el {date} ({old} → {new})',
  decommissionedOn: 'Fuera de servicio desde el {date}',
  colNumber: 'N.º',
  colTask: 'Tarea',
  colOverdue: 'Retraso',
  colOverdueSub: 'y última fecha conocida',
  colHours: 'Horómetro',
  colTotalHours: 'Horas totales',
  colHoursSub: 'en la última intervención',
  colDoneBy: 'Realizado por',
  colLocation: 'Lugar',
  colLocationSub: 'de la última intervención',
  dateUnknown: 'Fecha desconocida',
  neverLogged: 'nunca registrada',
  unknown: 'desconocido',
  daysLate: `{n}${NB}d`,
  hoursLate: `{n}${NB}h`,
  dueInDays: `en {n}${NB}d`,
  dueInHours: `en {n}${NB}h`,
  dueToday: 'hoy',
  dueNow: 'ahora',
  noExpiryDate: 'sin fecha de caducidad',
  readingUnknown: 'Lectura desconocida',
  noTaskSelected: 'Ninguna tarea seleccionada.',
  noteOverdue: 'Retraso: días (u horas) transcurridos desde el vencimiento de la tarea.',
  noteHours: 'Horómetro: lectura en la última intervención de la tarea.',
  noteTotalHours: `Horas totales: en la última intervención de la tarea, sumando todos los horómetros.`,
  noteUnknown: 'Fecha desconocida: ninguna intervención registrada para la tarea.',
  noteReading: 'Lectura desconocida: el horómetro aún no tiene lectura.',
  noteLocation: 'Lugar: donde se hizo la última intervención.',
}

const de: Record<ReportKey, string> = {
  workToDo: 'Auszuführende Arbeiten',
  lastInterventions: 'Letzte Arbeiten',
  asOf: 'Stand: {date}',
  hourMeter: 'Betriebsstunden {hours}',
  hourMeterTotal: 'Betriebsstunden {hours} · gesamt {total}',
  meterReplaced: 'Stundenzähler ersetzt am {date} ({old} → {new})',
  decommissionedOn: 'Außer Betrieb seit {date}',
  colNumber: 'Nr.',
  colTask: 'Aufgabe',
  colOverdue: 'Überfällig',
  colOverdueSub: 'und letztes bekanntes Datum',
  colHours: 'Zählerstand',
  colTotalHours: 'Gesamtstunden',
  colHoursSub: 'bei der letzten Arbeit',
  colDoneBy: 'Ausgeführt von',
  colLocation: 'Ort',
  colLocationSub: 'der letzten Arbeit',
  dateUnknown: 'Datum unbekannt',
  neverLogged: 'nie erfasst',
  unknown: 'unbekannt',
  daysLate: `{n}${NB}T`,
  hoursLate: `{n}${NB}h`,
  dueInDays: `in {n}${NB}T`,
  dueInHours: `in {n}${NB}h`,
  dueToday: 'heute',
  dueNow: 'jetzt',
  noExpiryDate: 'kein Ablaufdatum',
  readingUnknown: 'Stand unbekannt',
  noTaskSelected: 'Keine Aufgabe ausgewählt.',
  noteOverdue: 'Überfällig: Tage (oder Stunden) seit der Fälligkeit der Aufgabe.',
  noteHours: 'Zählerstand: Stand bei der letzten Arbeit an der Aufgabe.',
  noteTotalHours: `Gesamtstunden: bei der letzten Arbeit an der Aufgabe, über alle Stundenzähler.`,
  noteUnknown: 'Datum unbekannt: keine Arbeit für die Aufgabe erfasst.',
  noteReading: 'Stand unbekannt: der Zähler hat noch keinen Stand.',
  noteLocation: 'Ort: wo die letzte Arbeit ausgeführt wurde.',
}

const STRINGS: Record<ReportLang, Record<ReportKey, string>> = { en, fr, es, de }

/** Every key, for tests. */
export const reportKeys = Object.keys(en) as ReportKey[]

/** A string of the document in the report's language, its `{name}` placeholders filled from `params`. */
export function reportText(lang: ReportLang, key: ReportKey, params: Record<string, string> = {}): string {
  return STRINGS[lang][key].replace(/\{(\w+)\}/g, (placeholder, name: string) => params[name] ?? placeholder)
}
