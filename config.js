// הגדרות החיבור של אפליקציית ההזמנות (אין כאן שום נתוני הזמנות).
// לפני פרסום (רק אחרי אישור משה) יש למלא:
// 1. apiUrl: כתובת ה-/exec של פריסת ה-Apps Script החדשה של ההזמנות (Execute as: Me, Access: Anyone).
// 2. googleClientId: לקוח ה-OAuth של אפליקציית הקרדקס (אותו מקור https://moshe9842-oss.github.io).
// mockBackend: true = נתוני הדגמה מקומיים בלבד, בלי שרת ובלי התחברות. לפני עלייה לאוויר: false.
window.OFEK_ORDERS_CONFIG = {
  apiUrl: 'REPLACE_WITH_EXEC_URL',
  googleClientId: '640067389362-n2bha3o9d53ia9aaukhohmtara0ioe5h.apps.googleusercontent.com',
  mockBackend: true
};
