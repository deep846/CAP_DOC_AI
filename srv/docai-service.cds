using docai.demo as db from '../db/schema';

service DocAIService {
  entity ExtractedDocuments as projection on db.ExtractedDocuments;

  action extractInvoice(
    fileName     : String,
    fileContent  : LargeString,
    mimeType     : String
  ) returns ExtractedDocuments;
}