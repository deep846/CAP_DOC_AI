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
        "grossAmount",
        "currencyCode",
        "senderName",
        "senderAddress",
        "receiverName",
        "receiverAddress",
        "taxAmount",
        "netAmount",
        "purchaseOrderNumber"
      ],
      lineItemFields: [
        "description",
        "quantity",
        "unitPrice",
        "netAmount"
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