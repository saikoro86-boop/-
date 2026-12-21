// Supabase の接続先と、公開用の鍵(anon)。画面に置く前提の鍵で、秘密ではない。
// データを守っているのは、この鍵ではなく、schema.sql の権限(RLS)とログイン。
// service_role キー・secret キー・CODE_PEPPER は、ここには絶対に入れない。
window.TEAM_CONFIG = {
  SUPABASE_URL: 'https://papupnebwllcneknuqdh.supabase.co',
  // コート空き(空き状況アプリが公開しているデータの置き場。コーチの画面から読む)
  COURTS_URL: 'https://saikoro86-boop.github.io/tc-k7m2q9x4/',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBhcHVwbmVid2xsY25la251cWRoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU1MjQ4OTksImV4cCI6MjExMTEwMDg5OX0.rQa_LB8hTrF6czoPg-H8dxwKlf7VsIAkmr7pNtk36FE',
};
