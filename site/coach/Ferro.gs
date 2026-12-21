/**
 * @OnlyCurrentDoc
 *
 * Ferro – link della scheda per l'atleta (componente per Google Sheets).
 * Aggiunge al foglio il menu «Ferro → Link della scheda per l'atleta»: crea il link di Ferro con l'ID
 * di questo foglio e il nome della scheda aperta, con il codice QR e i pulsanti per copiarlo o mandarlo.
 *
 * Come si installa: nel foglio, Estensioni → Apps Script, incolla questo codice al posto di quello che c'è,
 * salva e ricarica il foglio. Al primo uso Google chiede il permesso: lo script lavora solo su questo foglio
 * (@OnlyCurrentDoc), non legge altri file e non manda dati a nessuno. Il link lo costruisce qui, nel foglio.
 *
 * Codice: https://github.com/JackMagna/ferro (site/coach/Ferro.gs). Licenza MIT.
 */

var FERRO_SITO = 'https://palestra-kohl.vercel.app';

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Ferro')
    .addItem("Link della scheda per l'atleta", 'ferroMostraLink')
    .addItem('Pagina per i coach', 'ferroPaginaCoach')
    .addToUi();
}

function onInstall() {
  onOpen();
}

/** Parametri del link: ID del foglio e nome della scheda aperta (quella che Ferro leggerà). */
function ferroParametri_() {
  var foglio = SpreadsheetApp.getActiveSpreadsheet();
  var scheda = foglio.getActiveSheet().getName();
  return '?id=' + encodeURIComponent(foglio.getId()) + '&tab=' + encodeURIComponent(scheda);
}

function ferroLink_() {
  return FERRO_SITO + '/scheda/' + ferroParametri_();
}

function ferroEscape_(testo) {
  return String(testo).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function ferroMostraLink() {
  var link = ferroLink_();
  var scheda = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet().getName();
  var messaggio = 'Ecco la tua scheda su Ferro: apri il link dal telefono. ' + link;
  var html =
    '<style>body{font:14px/1.5 Arial,sans-serif;margin:0;color:#222}input{width:100%;box-sizing:border-box;padding:8px;font-size:13px}' +
    '.riga{display:flex;gap:8px;margin-top:8px}button,a.btn{flex:1;padding:9px;border-radius:6px;border:1px solid #ccc;background:#fff;cursor:pointer;font-size:13px;text-align:center;text-decoration:none;color:#222}' +
    '.primo{background:#f0c33c!important;border-color:#f0c33c!important;font-weight:bold}#qr{text-align:center;margin:10px 0}#qr svg{width:180px;height:180px}.nota{color:#666;font-size:12px}</style>' +
    '<p>Link per la scheda <b>' + ferroEscape_(scheda) + '</b>. L\'atleta lo apre dal telefono e Ferro collega da solo questo foglio.</p>' +
    '<input id="link" readonly value="' + ferroEscape_(link) + '" onclick="this.select()">' +
    '<div class="riga"><button class="primo" id="copia">Copia il link</button>' +
    '<a class="btn" target="_blank" href="https://wa.me/?text=' + encodeURIComponent(messaggio) + '">WhatsApp</a></div>' +
    '<div id="qr"></div>' +
    '<p class="nota">Ricorda di condividere il foglio con l\'atleta come <b>Editor</b> (pulsante Condividi in alto a destra): ' +
    'Ferro legge la scheda e scrive lì i suoi carichi. Il link prende la scheda aperta adesso: se ne hai più di una, apri quella giusta prima di creare il link.</p>' +
    '<script src="' + FERRO_SITO + '/coach/qrcode.js"></script>' +
    '<script>' +
    'document.getElementById("copia").onclick=function(){var i=document.getElementById("link");i.select();document.execCommand("copy");this.textContent="Copiato";};' +
    'try{var q=qrcode(0,"M");q.addData(document.getElementById("link").value);q.make();document.getElementById("qr").innerHTML=q.createSvgTag({cellSize:4,margin:2,scalable:true});}catch(e){}' +
    '</script>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(380).setHeight(470), 'Ferro');
}

function ferroPaginaCoach() {
  var url = FERRO_SITO + '/coach/' + ferroParametri_();
  var html = '<p style="font:14px Arial,sans-serif">Apri la <a target="_blank" href="' + ferroEscape_(url) + '">pagina per i coach di Ferro</a>.</p>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(320).setHeight(90), 'Ferro');
}
