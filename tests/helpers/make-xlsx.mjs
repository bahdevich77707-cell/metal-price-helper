/* Сборка .xlsx из строк таблицы для тестов: { 'Лист1': [[...], ...] } → байты.
   Строки — inlineStr, числа — числами. Так в репозитории нет чужих файлов. */
import { makeZip } from './make-zip.mjs';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const col = (i) => (i < 26 ? '' : String.fromCharCode(64 + Math.floor(i / 26))) + String.fromCharCode(65 + (i % 26));

function sheetXml(rows) {
  const body = rows.map((row, r) => '<row r="' + (r + 1) + '">' + (row || []).map((v, c) => {
    if (v === null || v === undefined) return '';
    const ref = col(c) + (r + 1);
    return typeof v === 'number' ? '<c r="' + ref + '"><v>' + v + '</v></c>'
      : '<c r="' + ref + '" t="inlineStr"><is><t>' + esc(v) + '</t></is></c>';
  }).join('') + '</row>').join('');
  return '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + body + '</sheetData></worksheet>';
}

export function makeXlsx(sheets) {
  const names = Object.keys(sheets);
  const files = {
    '[Content_Types].xml': '<Types/>',
    'xl/workbook.xml': '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      names.map((n, i) => '<sheet name="' + esc(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      names.map((n, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') + '</Relationships>'
  };
  names.forEach((n, i) => { files['xl/worksheets/sheet' + (i + 1) + '.xml'] = sheetXml(sheets[n]); });
  return makeZip(files);
}
