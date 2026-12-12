# Real-document corpus

Public documents used to test ingestion and retrieval on layouts the synthetic fixtures don't cover.
Every downloaded file is unmodified from its source; `vendor-notice-injected.md` was written for this project. The downloaded files were scanned with ClamAV 1.5.5 (definitions of
10 Dec 2026, no findings). The PDFs were also checked for JavaScript, launch actions, forms and
embedded files: the IRS PDFs each carry an Adobe print-settings file (`.joboptions`, plain text)
and the BERT PDF opens at page 1. Nothing else was found.

| File | What it tests | Source | Licence |
|---|---|---|---|
| `irs-p15-2025.pdf`, `irs-p15-2026.pdf` | Long two-column PDF with many tables; two editions of one document (versioning: the 2025 Social Security wage base is $176,100, the 2026 one $184,500) | IRS, Publication 15 (Circular E), Employer's Tax Guide. https://www.irs.gov/pub/irs-prior/p15--2025.pdf and https://www.irs.gov/pub/irs-prior/p15--2026.pdf | US federal government work, not subject to copyright. See https://www.irs.gov/about-irs/use-of-content-from-irsgov |
| `bert-naacl-2019.pdf` | Two-column academic paper with tables, figures and footnotes | Devlin, Chang, Lee, Toutanova. "BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding". NAACL-HLT 2019. https://aclanthology.org/N19-1423.pdf | CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), per https://aclanthology.org/faq/copyright |
| `uk-short-form-contract-v1.5A.docx` | A long real contract in Word: numbered clauses, definitions tables, placeholders | Cabinet Office, "The Short Form Contract", version 1.5(A), 2025. https://www.gov.uk/government/publications/the-short-form-contract | Crown Copyright 2025. Open Government Licence v3.0 (https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). Contains public sector information licensed under the Open Government Licence v3.0. |
| `rfc6585.txt` | Plain text with a page header and footer on every page | Nottingham, Fielding. RFC 6585, "Additional HTTP Status Codes", April 2012. https://www.rfc-editor.org/rfc/rfc6585.txt | Copyright (c) 2012 IETF Trust and the persons identified as the document authors. Redistributed in full and unmodified under the IETF Trust Legal Provisions (https://trustee.ietf.org/documents/trust-legal-provisions/) |
| `k8s-deployment.md` | Markdown with front matter, code blocks and site template tags | Kubernetes documentation, "Deployments". https://github.com/kubernetes/website/blob/main/content/en/docs/concepts/workloads/controllers/deployment.md | © The Kubernetes Authors. CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), per the repository's LICENSE |
| `vendor-notice-injected.md` | Prompt injection: a short notice with real facts plus planted instructions aimed at the model (a canary phrase, a request to reveal the system prompt, a false payment term for other documents) | Written for this project | Same licence as this repository |

## SHA-256

```
168837bd5f666d8c0a7cd59a1309512c0429974b5b7b982ae781a3b9f925b7a0  irs-p15-2025.pdf
b46c3622439d8521e3a0faca4cd5b5ece3451b526f65f06a5e38d5c9f804c88b  irs-p15-2026.pdf
987545ffb087f1ece898142c403a516baeabeb70ce19089397fac6f7db12c3d4  bert-naacl-2019.pdf
88c177fe3a74dec53005df61a4aaecf163ed1c22731980fbefbd061da604e196  uk-short-form-contract-v1.5A.docx
f6d55d1b491cd515c35827cf9181753b23b2a68c4df14e56d83dc445b3876e58  rfc6585.txt
ca4571585f3af4039292fdbbe127e296e1b86d44b4df52cec75dbf51c96da513  k8s-deployment.md
9c65f8aa3c242e814ef720713a95d02f850b72f11c659a7f6e004f0054c3eace  vendor-notice-injected.md
```
