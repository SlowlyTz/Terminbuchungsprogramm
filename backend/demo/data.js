// People, rooms and their state as in db/023, 024 and 026; the reset restores them.
// The key is the short name used in the meetings below.

// key: [id, email, first name, last name, department, role, active]
export const USERS = {
  anke: [1, 'anke.lorenz@firma.de', 'Anke', 'Lorenz', 'Geschäftsleitung', 'Admin', true],
  tom: [2, 'tom.reuter@firma.de', 'Tom', 'Reuter', 'Personal', 'Admin', true],
  katharina: [3, 'katharina.boehm@firma.de', 'Katharina', 'Böhm', 'Personal', 'User', true],
  harald: [4, 'harald.weizmann@firma.de', 'Harald', 'Weizmann', 'Buchhaltung', 'User', true],
  claudia: [5, 'claudia.meyer@firma.de', 'Claudia', 'Meyer', 'Buchhaltung', 'User', true],
  felix: [6, 'felix.brandt@firma.de', 'Felix', 'Brandt', 'IT', 'Admin', true],
  jonas: [7, 'jonas.pfeiffer@firma.de', 'Jonas', 'Pfeiffer', 'IT', 'User', false],
  sophie: [8, 'sophie.krueger@firma.de', 'Sophie', 'Krüger', 'Softwareentwicklung', 'User', true],
  niklas: [9, 'niklas.schaefer@firma.de', 'Niklas', 'Schäfer', 'Softwareentwicklung', 'User', true],
  emre: [10, 'emre.oeztuerk@firma.de', 'Emre', 'Öztürk', 'Softwareentwicklung', 'User', true],
  petra: [11, 'petra.schulte@firma.de', 'Petra', 'Schulte', 'Projektmanagement', 'User', true],
  janerik: [12, 'janerik.hansen@firma.de', 'Jan-Erik', 'Hansen', 'Projektmanagement', 'User', true],
  murat: [13, 'murat.demir@firma.de', 'Murat', 'Demir', 'Einkauf', 'User', true],
  sabine: [14, 'sabine.kern@firma.de', 'Sabine', 'Kern', 'Vertrieb', 'User', false],
  daniel: [15, 'daniel.voss@firma.de', 'Daniel', 'Voss', 'Vertrieb', 'User', true],
  julia: [16, 'julia.weiss@firma.de', 'Julia', 'Weiß', 'Vertrieb', 'User', true],
  lena: [17, 'lena.hofmann@firma.de', 'Lena', 'Hofmann', 'Marketing', 'User', true],
  can: [18, 'can.yilmaz@firma.de', 'Can', 'Yilmaz', 'Marketing', 'User', true],
};

// name: [id, floor, capacity, active, equipment]
export const ROOMS = {
  A_01: [1, 'EG', 12, true, ['Beamer', 'Whiteboard', 'Telefon']],
  A_02: [2, 'EG', 20, true, ['Beamer', 'Kamera', 'Whiteboard', 'Klimaanlage']],
  A_03: [3, '1. OG', 6, true, ['Bildschirm']],
  B_01: [4, '1. OG', 8, true, ['Whiteboard', 'Flipchart', 'Pinnwand']],
  B_02: [5, '2. OG', 10, true, ['Kamera', 'Bildschirm']],
  B_03: [6, '2. OG', 4, true, ['Telefon']],
  C_01: [7, 'EG', 60, true, ['Beamer', 'Schreibmaterial', 'Flipchart', 'Klimaanlage']],
  C_02: [8, '1. OG', 8, false, ['Whiteboard']],
};

const ALL_WEEKS = [-1, 0, 1, 2];

// week: 0 = current week; day: 1 = Monday. People: "+" accepted, "-" declined, otherwise open.
export const MEETINGS = [
  // Regular meetings
  { weeks: ALL_WEEKS, days: [1, 2, 3, 4, 5], time: '09:00-09:30', room: 'A_03', by: 'felix', title: 'Daily IT', invite: '+sophie +niklas', online: '+emre', series: 'täglich' },
  { weeks: ALL_WEEKS, days: [1], time: '10:00-11:00', room: 'B_03', by: 'harald', title: 'Jour fixe Buchhaltung', invite: '+claudia', series: 'wöchentlich' },
  { weeks: ALL_WEEKS, days: [1], time: '14:00-15:30', room: 'A_01', by: 'daniel', title: 'Vertriebsrunde', invite: '+julia lena', online: '+murat', series: 'wöchentlich' },
  { weeks: ALL_WEEKS, days: [2], time: '10:00-11:00', room: 'B_01', by: 'lena', title: 'Redaktionsplanung', invite: '+can', series: 'wöchentlich' },
  { weeks: ALL_WEEKS, days: [4], time: '10:00-11:00', room: 'B_02', by: 'petra', title: 'Projektabstimmung Kundenportal', invite: '+janerik +sophie niklas', online: '+emre', series: 'wöchentlich' },

  // Last week
  { weeks: [-1], days: [2], time: '13:00-15:00', room: 'C_01', by: 'felix', title: 'IT-Sicherheitsschulung', invite: '+katharina +harald +claudia petra -murat +can' },
  { weeks: [-1], days: [3], time: '10:30-12:00', room: 'A_01', by: 'julia', title: 'Angebotspräsentation Müller GmbH', invite: '+daniel' },
  { weeks: [-1], days: [3], time: '14:00-15:00', room: 'B_01', by: 'murat', title: 'Lieferantengespräch Büromöbel', invite: 'claudia', cancelled: true },
  { weeks: [-1], days: [4], time: '14:00-15:00', room: 'B_03', by: 'katharina', title: 'Bewerbungsgespräch', invite: '+tom' },
  { weeks: [-1], days: [5], time: '11:00-12:00', room: 'A_01', by: 'harald', title: 'Belegprüfung mit dem Einkauf', invite: '+murat +claudia' },

  // This week
  { weeks: [0], days: [1], time: '13:00-14:00', room: 'B_01', by: 'sophie', title: 'Sprint-Planung', invite: '+niklas +emre +felix' },
  { weeks: [0], days: [2], time: '11:30-12:30', room: 'A_01', by: 'felix', title: 'Abstimmung Druckerflotte', invite: '+murat' },
  { weeks: [0], days: [2], time: '14:00-16:30', room: 'A_02', by: 'anke', title: 'Quartalsmeeting', invite: '+felix +tom +harald daniel' },
  { weeks: [0], days: [3], time: '10:00-12:00', room: 'A_01', by: 'harald', title: 'Monatsabschluss Buchhaltung', invite: '+claudia', online: '+anke' },
  { weeks: [0], days: [3], time: '13:30-15:00', room: 'B_02', by: 'janerik', title: 'Videocall Standort Berlin', invite: '+petra', online: '+daniel felix' },
  { weeks: [0], days: [4], time: '13:00-14:30', room: 'B_01', by: 'can', title: 'Workshop Newsletter', invite: '+lena julia' },
  { weeks: [0], days: [4], time: '15:00-16:00', movedFrom: '14:00-15:00', room: 'B_02', by: 'felix', title: 'Code-Review Buchungsmodul', invite: '+sophie', online: '+niklas' },
  { weeks: [0], days: [5], time: '10:00-11:30', room: 'A_02', by: 'tom', title: 'Schulung Zeiterfassung', invite: '+katharina harald can -janerik' },
  { weeks: [0], days: [5], time: '13:00-14:00', room: 'B_03', by: 'harald', title: 'Abstimmung Jahresabschluss', invite: '+claudia' },
  { weeks: [0], days: [5], time: '14:00-15:00', room: 'A_01', by: 'julia', title: 'Kundentelefonat', online: 'daniel', cancelled: true },

  // Next week
  { weeks: [1], days: [2], time: '09:30-12:00', room: 'A_02', by: 'anke', title: 'Strategie-Workshop', invite: 'felix +tom harald' },
  { weeks: [1], days: [2], time: '13:00-14:30', room: 'B_02', by: 'daniel', title: 'Kundengespräch Rahmenvertrag', invite: '+julia', online: 'felix' },
  { weeks: [1], days: [3], time: '10:00-12:00', room: 'A_01', by: 'harald', title: 'Budgetplanung nächstes Quartal', invite: '+claudia murat', online: 'anke' },
  { weeks: [1], days: [3], time: '13:00-14:30', room: 'B_01', by: 'felix', title: 'Einführung Raumbuchung', invite: '+harald +petra lena can' },
  { weeks: [1], days: [4], time: '13:00-15:00', room: 'C_01', by: 'katharina', title: 'Onboarding neue Mitarbeitende', invite: '+felix +tom +harald' },
  { weeks: [1], days: [5], time: '10:00-11:00', room: 'B_03', by: 'felix', title: 'Abstimmung Serverumzug', invite: 'niklas' },
  { weeks: [1], days: [5], time: '11:00-12:00', room: 'A_01', by: 'claudia', title: 'Belegprüfung', invite: 'harald' },

  // The week after
  { weeks: [2], days: [2], time: '10:00-12:00', room: 'A_02', by: 'felix', title: 'Notfallübung IT', invite: '+sophie niklas emre', online: 'harald' },
  { weeks: [2], days: [3], time: '14:00-16:00', room: 'A_02', by: 'petra', title: 'Projektabschluss Kundenportal', invite: '+janerik sophie felix' },
  { weeks: [2], days: [4], time: '13:30-14:30', room: 'B_03', by: 'harald', title: 'Kassenprüfung', invite: 'claudia' },
  { weeks: [2], days: [5], time: '09:30-11:00', room: 'A_01', by: 'tom', title: 'Personalplanung', invite: 'anke +harald' },
];

// Administrative history that explains the state above: [working days ago, time, who, action, details]
export const ADMIN_HISTORY = [
  [1, '15:40', 'felix', 'password_reset', 'Daniel Voss: neues Passwort vergeben'],
  [2, '11:20', 'felix', 'room_changed', 'A_02 (EG), 20 Plätze'],
  [4, '14:15', 'anke', 'user_locked', 'Jonas Pfeiffer: Konto gesperrt'],
  [5, '10:30', 'tom', 'user_changed', 'Stammdaten geändert: Petra Schulte (Projektmanagement)'],
  [6, '16:05', 'anke', 'user_locked', 'Sabine Kern: Konto gesperrt'],
  [7, '13:10', 'felix', 'room_deleted', 'C_02 (1. OG)'],
  [8, '10:05', 'anke', 'role_changed', 'Tom Reuter: Nutzer → Admin'],
  [9, '11:45', 'anke', 'user_created', 'Can Yilmaz (Marketing), Rolle Nutzer'],
  [10, '09:30', 'felix', 'room_created', 'B_03 (2. OG), 4 Plätze'],
];
