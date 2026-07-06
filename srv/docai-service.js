const cds = require("@sap/cds");
const {
  uploadDocumentToDox,
  getDoxJobResult
} = require("./lib/dox-client");

module.exports = cds.service.impl(async function () {
  const { ExtractedDocuments } = this.entities;

  this.on("extractInvoice", async (req) => {
    const { fileName, fileContent, mimeType } = req.data;

    if (!fileName || !fileContent) {
      return req.error(400, "fileName and fileContent are required");
    }

    const buffer = Buffer.from(fileContent, "base64");

    // 1. Upload document to SAP Document AI
    const uploadResponse = await uploadDocumentToDox({
      buffer,
      fileName,
      mimeType
    });

    const jobId = uploadResponse.id || uploadResponse.jobId;

    if (!jobId) {
      return req.error(500, "Document AI did not return job id");
    }

    // 2. Poll result
    let result;
    let status = "PENDING";

    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 3000));

      result = await getDoxJobResult(jobId);
      status = result.status;

      if (status === "DONE" || status === "READY" || status === "CONFIRMED") {
        break;
      }

      if (status === "FAILED") {
        return req.error(500, "Document AI extraction failed");
      }
    }

    // 3. Extract fields from result
    const extraction = result.extraction || {};
    const headerFields = extraction.headerFields || [];

    const getFieldValue = (name) => {
      const field = headerFields.find((f) => f.name === name);
      return field?.value || field?.rawValue || null;
    };

    const invoiceNo = getFieldValue("documentNumber");
    const invoiceDate = getFieldValue("documentDate");
    const grossAmount = getFieldValue("grossAmount");
    const currency = getFieldValue("currencyCode");
    const supplierName = getFieldValue("senderName");

    // 4. Store in CAP DB
    const inserted = await INSERT.into(ExtractedDocuments).entries({
      ID: cds.utils.uuid(),
      fileName,
      documentType: "invoice",
      jobId,
      status,
      invoiceNo,
      invoiceDate,
      grossAmount: grossAmount ? Number(grossAmount) : null,
      currency,
      supplierName,
      rawResult: JSON.stringify(result),
      createdAt: new Date()
    });

    // 5. Return stored record
    const saved = await SELECT.one
      .from(ExtractedDocuments)
      .where({ jobId });

    return saved;
  });
});