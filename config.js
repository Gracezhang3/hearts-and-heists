// App settings. The Supabase anon key is meant to be public: your data is
// protected by the row-level security rules in supabase/schema.sql.
// Leave the placeholders as they are to run in DEMO mode (this device only).
window.APP_CONFIG = {
  APP_NAME: 'Hearts & Heists',
  SUPABASE_URL: 'https://syxludakxorhwufwsivw.supabase.co',          // e.g. https://abcd1234.supabase.co
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN5eGx1ZGFreG9yaHd1ZndzaXZ3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgyMjQzMjQsImV4cCI6MjExMzgwMDMyNH0.DU7PSUp5SXHMBmH6AwNVc0tlQQW3fmhTH58447Dfvrs',
  DEFAULT_CENTER: [40.7128, -74.006],         // map start point before GPS kicks in
  // Public half of the push-notification key pair (the private half is in secrets/, never commit it).
  VAPID_PUBLIC_KEY: 'BKTOhT2kks171RQr6yu82v-MxXQeS2EMgbU2e1yfg0lwf_p_4rmPV3ew2M-UGQ_oWmrJlIZ8M05WwZV55xmhusg',
};
