namespace docai.demo;

entity ExtractedDocuments {
  key ID           : UUID;
      fileName     : String;
      documentType : String;
      jobId        : String;
      status       : String;
      invoiceNo    : String;
      invoiceDate  : String;
      grossAmount  : Decimal(15,2);
      currency     : String;
      supplierName : String;
      rawResult    : LargeString;
      createdAt    : Timestamp;
}