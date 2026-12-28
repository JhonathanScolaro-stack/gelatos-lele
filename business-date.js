/* Datas civis da Gelatos Lele: atendimento e operação seguem Brasília,
   independentemente do fuso do celular. Datas YYYY-MM-DD não são instantes. */
(() => {
  'use strict';
  const zone = 'America/Sao_Paulo';
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short'
  });
  const parts = (date = new Date()) => Object.fromEntries(formatter.formatToParts(date).map(({type,value}) => [type,value]));
  const dateKey = (date = new Date()) => { const p = parts(date); return p.year + '-' + p.month + '-' + p.day; };
  const hourMinute = (date = new Date()) => { const p = parts(date); return p.hour + ':' + p.minute; };
  const civil = key => new Date(key + 'T12:00:00Z');
  const valid = key => /^\d{4}-\d{2}-\d{2}$/.test(String(key || '')) && Number.isFinite(civil(key).getTime()) && civil(key).toISOString().slice(0,10) === key;
  const addDays = (key, days) => { const date = civil(key); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0,10); };
  const weekday = (date = new Date()) => civil(dateKey(date)).getUTCDay();
  const weekStart = (date = new Date()) => addDays(dateKey(date), -((weekday(date) + 6) % 7));
  window.GelatosDate = Object.freeze({dateKey,hourMinute,valid,addDays,weekday,weekStart});
})();
