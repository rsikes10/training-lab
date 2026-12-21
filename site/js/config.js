// Fill these in from Supabase: Project Settings > API.
// The anon key is designed to be public: row level security keeps every row private to you.
// NEVER put the service_role key here.
window.TL_CONFIG = {
  supabaseUrl: 'https://zdmmjskhbfhxkpssqoac.supabase.co',
  supabaseAnonKey: 'sb_publishable_qKpNO_NtILtKZrnawWoQ7g_wcb_BcVa',

  // Personal settings used by the metrics
  maxHR: 190,            // max heart rate; Garmin shows an estimate under Heart Rate Zones
  easyHRCeiling: 152,    // runs at or below this average HR count as "easy" for aerobic efficiency
  bodyweightLb: null,    // used for the DOTS score until you log bodyweight
  female: false,         // DOTS coefficients
  bigThree: ['Back squat', 'Bench press', 'Deadlift'],
};
