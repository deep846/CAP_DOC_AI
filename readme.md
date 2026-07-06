# SAP Document AI Integration with SAP CAP

This guide explains how to integrate **SAP Document AI / SAP Document Information Extraction** with an **SAP CAP Node.js** application.

The flow is:

```text
PDF Invoice
   ↓
CAP OData Action
   ↓
OAuth Token from SAP XSUAA
   ↓
SAP Document AI API
   ↓
Extraction Result
   ↓
CAP Database Table
```

---

## 1. Prerequisites

You need:

- SAP BTP trial or enterprise account
- Cloud Foundry enabled in your subaccount
- SAP Document AI / Document Information Extraction service instance
- Service key for Document AI
- Node.js installed
- CAP CLI installed
- Postman or VS Code REST Client
- Sample PDF invoice

Install CAP CLI if not already installed:

```bash
npm install -g @sap/cds-dk
```

Check installation:

```bash
cds --version
node --version
npm --version
```

---

## 2. Create SAP Document AI Service in SAP BTP

1. Log in to **SAP BTP Cockpit**.
2. Open your **Subaccount**.
3. Go to **Service Marketplace**.
4. Search for:

```text
SAP Document AI Trial
```

or:

```text
Document Information Extraction
```

5. Click **Create**.
6. Select service plan:

```text
default
```

7. Select runtime:

```text
Cloud Foundry
```

8. Give the instance a name, for example:

```text
docai
```

9. Finish the wizard.

---

## 3. Create Service Key

1. Open the created Document AI service instance.
2. Go to **Service Keys**.
3. Click **Create Service Key**.
4. Name it:

```text
docai-key
```

5. Copy the generated JSON.

You need these values from the service key:

```json
{
  "url": "https://us10-trial.doc.cloud.sap",
  "resturl": "/document-information-extraction/v1/",
  "uaa": {
    "clientid": "...",
    "clientsecret": "...",
    "url": "https://....authentication....hana.ondemand.com"
  }
}
```

> Do not commit the client secret to Git.

---

## 4. Create CAP Project

Create a new CAP application:

```bash
mkdir cap-docai-demo
cd cap-docai-demo
cds init
npm install
```

Install required packages:

```bash
npm install axios form-data dotenv multer
```

Used packages:

- `axios` — HTTP calls
- `form-data` — multipart file upload
- `dotenv` — local environment variables
- `multer` — optional multipart upload handling

---

## 5. Create `.env` File

Create a `.env` file in the root of your CAP project:

```env
# SAP Document AI / Document Information Extraction
DOX_URL=https://us10-trial.doc.cloud.sap
DOX_API_URL=https://us10-trial.doc.cloud.sap
DOX_REST_PATH=/document-information-extraction/v1
DOX_ODATA_PATH=/document-ai/v1

# XSUAA OAuth Credentials
DOX_CLIENT_ID=PASTE_CLIENT_ID_HERE
DOX_CLIENT_SECRET=PASTE_CLIENT_SECRET_HERE
DOX_UAA_URL=https://YOUR_SUBACCOUNT.authentication.us10.hana.ondemand.com
DOX_TOKEN_URL=https://YOUR_SUBACCOUNT.authentication.us10.hana.ondemand.com/oauth/token

# Useful endpoint
DOX_DOCUMENT_JOBS_URL=https://us10-trial.doc.cloud.sap/document-information-extraction/v1/document/jobs
```

For your provided service key, the main values are:

```env
DOX_API_URL=https://us10-trial.doc.cloud.sap
DOX_REST_PATH=/document-information-extraction/v1
DOX_UAA_URL=https://e0a7df49trial.authentication.us10.hana.ondemand.com
DOX_TOKEN_URL=https://e0a7df49trial.authentication.us10.hana.ondemand.com/oauth/token
DOX_DOCUMENT_JOBS_URL=https://us10-trial.doc.cloud.sap/document-information-extraction/v1/document/jobs
```

> Keep `DOX_CLIENT_SECRET` private.

---

## 6. Create CAP Data Model

Create or update:

```text
db/schema.cds
```

```cds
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
```

This table stores selected extracted fields and the full raw Document AI response JSON.

---

## 7. Define CAP Service

Create or update:

```text
srv/docai-service.cds
```

```cds
using docai.demo as db from '../db/schema';

service DocAIService {
  entity ExtractedDocuments as projection on db.ExtractedDocuments;

  action extractInvoice(
    fileName     : String,
    fileContent  : LargeString,
    mimeType     : String
  ) returns ExtractedDocuments;
}
```

The action receives:

- `fileName` — name of the PDF file
- `fileContent` — Base64 encoded PDF content
- `mimeType` — usually `application/pdf`

---

## 8. Create Document AI Client Utility

Create:

```text
srv/lib/dox-client.js
```

```js
const axios = require("axios");
const FormData = require("form-data");
require("dotenv").config();

async function getAccessToken() {
  const tokenUrl = `${process.env.DOX_UAA_URL}/oauth/token`;

  const response = await axios.post(
    tokenUrl,
    new URLSearchParams({
      grant_type: "client_credentials"
    }),
    {
      auth: {
        username: process.env.DOX_CLIENT_ID,
        password: process.env.DOX_CLIENT_SECRET
      },
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      }
    }
  );

  return response.data.access_token;
}

async function uploadDocumentToDox({ buffer, fileName, mimeType }) {
  const token = await getAccessToken();

  const form = new FormData();

  form.append("file", buffer, {
    filename: fileName,
    contentType: mimeType || "application/pdf"
  });

  const options = {
    clientId: "default",
    documentType: "invoice",
    extraction: {
      headerFields: [
        "documentNumber",
        "documentDate",
        "purchaseOrderNumber",
        "netAmount",
        "grossAmount",
        "taxAmount",
        "currencyCode",
        "senderName",
        "senderAddress",
        "receiverName",
        "receiverAddress",
        "paymentTerms",
        "senderBankAccount"
      ],
      lineItemFields: [
        "description",
        "netAmount",
        "quantity",
        "unitPrice",
        "materialNumber"
      ]
    }
  };

  form.append("options", JSON.stringify(options));

  const uploadUrl =
    `${process.env.DOX_API_URL}/document-information-extraction/v1/document/jobs`;

  const response = await axios.post(uploadUrl, form, {
    headers: {
      Authorization: `Bearer ${token}`,
      ...form.getHeaders()
    }
  });

  return response.data;
}

async function getDoxJobResult(jobId) {
  const token = await getAccessToken();

  const resultUrl =
    `${process.env.DOX_API_URL}/document-information-extraction/v1/document/jobs/${jobId}`;

  const response = await axios.get(resultUrl, {
    headers: {
      Authorization: `Bearer ${token}`
    }
  });

  return response.data;
}

module.exports = {
  getAccessToken,
  uploadDocumentToDox,
  getDoxJobResult
};
```

---

## 9. Implement CAP Service Handler

Create:

```text
srv/docai-service.js
```

```js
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

    const uploadResponse = await uploadDocumentToDox({
      buffer,
      fileName,
      mimeType
    });

    const jobId = uploadResponse.id || uploadResponse.jobId;

    if (!jobId) {
      return req.error(500, "Document AI did not return job id");
    }

    let result;
    let status = "PENDING";

    for (let i = 0; i < 20; i++) {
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

    await INSERT.into(ExtractedDocuments).entries({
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

    const saved = await SELECT.one
      .from(ExtractedDocuments)
      .where({ jobId });

    return saved;
  });
});
```

---

## 10. Run the CAP Application

Start the CAP server:

```bash
cds watch
```

Open:

```text
http://localhost:4004
```

You should see your service listed.

For this service:

```cds
service DocAIService
```

CAP normally exposes it as:

```text
/odata/v4/doc-ai-service
```

So metadata should be available at:

```text
http://localhost:4004/odata/v4/doc-ai-service/$metadata
```

---

## 11. Convert PDF to Base64

Place your PDF in the project folder, for example:

```text
invoice.pdf
```

Convert it to Base64:

```bash
base64 -w 0 invoice.pdf > invoice-base64.txt
```

Alternative Node.js command:

```bash
node -e "console.log(require('fs').readFileSync('invoice.pdf').toString('base64'))" > invoice-base64.txt
```

If your file is in another folder, use the correct path:

```bash
node -e "console.log(require('fs').readFileSync('../invoice.pdf').toString('base64'))" > invoice-base64.txt
```

Check output:

```bash
head -c 50 invoice-base64.txt
```

For a PDF, it usually starts with:

```text
JVBERi0x
```

---

## 12. Create HTTP Test File

Create:

```text
docai-service-test.http
```

```http
### Variables
@baseUrl = http://localhost:4004
@servicePath = /odata/v4/doc-ai-service


### 1. Check CAP server
GET {{baseUrl}}
Accept: text/html


### 2. Check service metadata
GET {{baseUrl}}{{servicePath}}/$metadata
Accept: application/xml


### 3. Get all extracted documents
GET {{baseUrl}}{{servicePath}}/ExtractedDocuments
Accept: application/json


### 4. Call extractInvoice action
POST {{baseUrl}}{{servicePath}}/extractInvoice
Content-Type: application/json
Accept: application/json

{
  "fileName": "invoice.pdf",
  "fileContent": "PASTE_BASE64_CONTENT_HERE",
  "mimeType": "application/pdf"
}


### 5. Check extracted documents after action call
GET {{baseUrl}}{{servicePath}}/ExtractedDocuments
Accept: application/json
```

Replace:

```text
PASTE_BASE64_CONTENT_HERE
```

with the content from:

```text
invoice-base64.txt
```

---

## 13. Test with Postman

Request:

```http
POST http://localhost:4004/odata/v4/doc-ai-service/extractInvoice
Content-Type: application/json
```

Body:

```json
{
  "fileName": "invoice.pdf",
  "mimeType": "application/pdf",
  "fileContent": "PASTE_BASE64_CONTENT_HERE"
}
```

Expected response:

```json
{
  "ID": "...",
  "fileName": "invoice.pdf",
  "documentType": "invoice",
  "jobId": "...",
  "status": "READY",
  "invoiceNo": "...",
  "invoiceDate": "...",
  "grossAmount": 1234.56,
  "currency": "EUR",
  "supplierName": "...",
  "rawResult": "{...}"
}
```

---

## 14. Optional Multipart Upload Endpoint

Base64 is simple for testing, but for large PDFs, multipart upload is better.

Create:

```text
srv/server.js
```

```js
const cds = require("@sap/cds");
const multer = require("multer");
const { uploadDocumentToDox, getDoxJobResult } = require("./lib/dox-client");

const upload = multer();

cds.on("bootstrap", (app) => {
  app.post("/upload-invoice", upload.single("file"), async (req, res) => {
    try {
      const file = req.file;

      if (!file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      const uploadResponse = await uploadDocumentToDox({
        buffer: file.buffer,
        fileName: file.originalname,
        mimeType: file.mimetype
      });

      const jobId = uploadResponse.id || uploadResponse.jobId;

      let result;

      for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        result = await getDoxJobResult(jobId);

        if (
          result.status === "DONE" ||
          result.status === "READY" ||
          result.status === "CONFIRMED"
        ) {
          break;
        }
      }

      res.json({
        jobId,
        result
      });
    } catch (error) {
      console.error(error);
      res.status(500).json({
        error: error.message
      });
    }
  });
});

module.exports = cds.server;
```

Test multipart upload:

```http
POST http://localhost:4004/upload-invoice
Content-Type: multipart/form-data
```

Form data:

```text
file = invoice.pdf
```

---

## 15. Deploy to SAP BTP Cloud Foundry

Create:

```text
manifest.yml
```

```yaml
applications:
  - name: cap-docai-demo
    memory: 512M
    buildpacks:
      - nodejs_buildpack
    command: npm start
    services:
      - docai
    env:
      DOX_API_URL: https://us10-trial.doc.cloud.sap
      DOX_UAA_URL: https://YOUR_SUBACCOUNT.authentication.us10.hana.ondemand.com
      DOX_CLIENT_ID: YOUR_CLIENT_ID
      DOX_CLIENT_SECRET: YOUR_CLIENT_SECRET
```

Deploy:

```bash
cf login
cf push
```

> For production, avoid hardcoding secrets in `manifest.yml`. Prefer service binding or secure environment configuration.

---

## 16. Common Issues

### Issue: `ENOENT: no such file or directory`

Example:

```text
Error: ENOENT: no such file or directory, open 'invoice.pdf'
```

Fix:

```bash
ls -l
find . -iname "*.pdf"
```

Use the correct path:

```bash
node -e "console.log(require('fs').readFileSync('./correct-path/invoice.pdf').toString('base64'))" > invoice-base64.txt
```

---

### Issue: `400 Required form-data not provided: options`

Make sure options is appended as a JSON string:

```js
form.append("options", JSON.stringify(options));
```

---

### Issue: `401 Unauthorized`

Check:

```env
DOX_CLIENT_ID
DOX_CLIENT_SECRET
DOX_UAA_URL
```

Also check token endpoint:

```text
/oauth/token
```

and grant type:

```text
client_credentials
```

---

### Issue: Job remains `PENDING`

Increase polling attempts:

```js
for (let i = 0; i < 30; i++) {
  await new Promise((resolve) => setTimeout(resolve, 5000));
}
```

---

### Issue: CAP service path not found

Open:

```text
http://localhost:4004
```

Check the exact service URL listed by CAP and update:

```http
@servicePath = /odata/v4/YOUR_ACTUAL_SERVICE_PATH
```

---

## 17. Recommended Project Structure

```text
cap-docai-demo/
│
├── db/
│   └── schema.cds
│
├── srv/
│   ├── docai-service.cds
│   ├── docai-service.js
│   ├── server.js
│   └── lib/
│       └── dox-client.js
│
├── .env
├── docai-service-test.http
├── invoice.pdf
├── invoice-base64.txt
├── package.json
├── manifest.yml
└── README.md
```

---

## 18. End-to-End Checklist

- [ ] SAP Document AI service instance created
- [ ] Service key generated
- [ ] `.env` configured
- [ ] CAP data model created
- [ ] CAP service action created
- [ ] OAuth token generation working
- [ ] PDF converted to Base64
- [ ] CAP action tested using HTTP file or Postman
- [ ] PDF uploaded to SAP Document AI
- [ ] Job result received
- [ ] Extracted fields saved in CAP DB
- [ ] `ExtractedDocuments` entity returns saved data

---

## 19. Useful Commands

Start CAP:

```bash
cds watch
```

Find PDF files:

```bash
find . -iname "*.pdf"
```

Convert PDF to Base64:

```bash
base64 -w 0 invoice.pdf > invoice-base64.txt
```

Check Base64 output:

```bash
head -c 50 invoice-base64.txt
```

Install dependencies:

```bash
npm install axios form-data dotenv multer
```

Deploy to Cloud Foundry:

```bash
cf push
```