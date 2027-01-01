// Mantenha a edição legacy para navegadores/WebViews compatíveis com a NEKA.
// Exporte apenas a API usada pelo leitor, deixando a carga sob demanda.
export {
  getDocument,
  GlobalWorkerOptions,
} from "pdfjs-dist/legacy/build/pdf.mjs";
