// הגדרות החיבור של אפליקציית ההזמנות (אין כאן שום נתוני הזמנות).
// מצב הדגמה מקומי נפתח רק עם ?demo=1 בכתובת.
window.OFEK_ORDERS_CONFIG = {
  apiUrl: 'https://script.google.com/macros/s/AKfycbw-q_xXrDRmSCgbjdVrajsbkBlLqTsWpkjYYnLqsWM4asEV70DXdfPzv1J8uhd6yXzttA/exec',
  googleClientId: '640067389362-n2bha3o9d53ia9aaukhohmtara0ioe5h.apps.googleusercontent.com',
  mockBackend: new URLSearchParams(window.location.search).get('demo') === '1'
};
