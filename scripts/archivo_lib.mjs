// Archivo de SUMINISTROS de todos los organismos (no solo EPI) · lectura de entradas CODICE.
// Petición de Xabi (3-nov-2026): «poder buscar los órganos públicos y ver su historial».
// Son ~18.600 licitaciones de suministro al mes: no caben en el Supabase del CRM (500 MB y se
// bloquearía), así que el archivo vive en ficheros: uno por organismo, publicados con el panel.
import { puntuar, horaMadridAISO, provinciaPorNuts } from '../supabase/functions/lc-recolector/nucleo.js';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function des(s) {
  if (s == null) return null;
  return String(s).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ENT[e])
    .replace(/\s+/g, ' ').trim();
}
const uno = (x, re) => { const m = re.exec(x); return m ? des(m[1]) : null; };
const num = (s) => { const n = Number(String(s ?? '').replace(',', '.')); return s != null && s !== '' && Number.isFinite(n) ? n : null; };
const bloques = (x, et) => x.match(new RegExp(`<${et}[ >][\\s\\S]*?</${et}>`, 'g')) || [];

/** Entrada CODICE → registro compacto si es un SUMINISTRO (tipo 1), si no null. */
export function leerSuministro(e, fuente) {
  const proyecto = (e.replace(new RegExp('<cac:ProcurementProjectLot[ >][\\s\\S]*?</cac:ProcurementProjectLot>', 'g'), '')
    .match(/<cac:ProcurementProject>[\s\S]*?<\/cac:ProcurementProject>/) || [''])[0];
  if (uno(proyecto, /<cbc:TypeCode[^>]*>([^<]+)</) !== '1') return null;
  const idNum = uno(e, /<id>[^<]*?(\d+)<\/id>/);
  const titulo = uno(e, /<title>([\s\S]*?)<\/title>/) || '';
  const cpv = [...new Set([...e.matchAll(/<cbc:ItemClassificationCode[^>]*>(\d{8})/g)].map((m) => m[1]))];
  const parte = (e.match(/<cac-place-ext:LocatedContractingParty>[\s\S]*?<\/cac:Party>/) || [''])[0];
  const lugar = (proyecto.match(/<cac:RealizedLocation>[\s\S]*?<\/cac:RealizedLocation>/) || [''])[0];
  const proceso = (e.match(/<cac:TenderingProcess>[\s\S]*?<\/cac:TenderingProcess>/) || [''])[0];
  const plazoB = (proceso.match(/<cac:TenderSubmissionDeadlinePeriod>[\s\S]*?<\/cac:TenderSubmissionDeadlinePeriod>/) || [''])[0];
  const pubs = [...e.matchAll(/<cac-place-ext:AdditionalPublicationDocumentReference>\s*<cbc:IssueDate>([^<]+)/g)].map((m) => m[1]).sort();
  const adj = bloques(e, 'cac:TenderResult').map((r) => [
    uno(r, /<cac:WinningParty>[\s\S]*?<cbc:Name>([\s\S]*?)<\/cbc:Name>/),
    uno(r, /<cac:WinningParty>[\s\S]*?<cbc:ID[^>]*>([^<]+)/),
    num(uno(r, /<cac:LegalMonetaryTotal>[\s\S]*?<cbc:TaxExclusiveAmount[^>]*>([^<]+)/)),
    uno(r, /<cbc:AwardDate>([^<]+)/),
    uno(r, /<cac:AwardedTenderedProject>[\s\S]*?<cbc:ProcurementProjectLotID>([^<]+)/),
    num(uno(r, /<cbc:ReceivedTenderQuantity>([^<]+)/)),
  ]).filter((a) => a[0]);
  const nombre = uno(parte, /<cac:PartyName>\s*<cbc:Name>([\s\S]*?)<\/cbc:Name>/);
  if (!nombre) return null;
  return {
    i: `${fuente}:${idNum}`,
    e: uno(e, /<cbc:ContractFolderID>([\s\S]*?)<\/cbc:ContractFolderID>/),
    t: titulo.slice(0, 400),
    o: nombre,
    n: uno(parte, /<cbc:ID schemeName="NIF">([^<]+)/),
    p: uno(lugar, /<cbc:CountrySubentity>([^<]+)/) || provinciaPorNuts(uno(lugar, /<cbc:CountrySubentityCode[^>]*>([^<]+)/)) || uno(parte, /<cbc:CityName>([^<]+)/),
    c: cpv.slice(0, 6),
    im: num(uno(proyecto, /<cbc:TaxExclusiveAmount[^>]*>([^<]+)/)),
    es: uno(e, /<cbc-place-ext:ContractFolderStatusCode[^>]*>([^<]+)</),
    f: (pubs[0] || '').slice(0, 10) || null,
    pl: horaMadridAISO(uno(plazoB, /<cbc:EndDate>([^<]+)/), uno(plazoB, /<cbc:EndTime>([^<]+)/)),
    a: adj,
    u: uno(e, /<link href="([^"]+)"/),
    up: uno(e, /<updated>([^<]+)<\/updated>/),
    epi: puntuar({ cpv, titulo }).esEpi || undefined,
    ct: { m: uno(parte, /<cbc:ElectronicMail>([^<]+)/), tel: uno(parte, /<cbc:Telephone>([^<]+)/), w: uno(parte, /<cbc:WebsiteURI>([^<]+)/) },
  };
}
