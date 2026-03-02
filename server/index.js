import { existsSync } from 'node:fs';
import { config as loadEnv } from 'dotenv';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { ChatOpenAI, OpenAIEmbeddings } from '@langchain/openai';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { PDFLoader } from '@langchain/community/document_loaders/fs/pdf';
import { CharacterTextSplitter } from '@langchain/textsplitters';
import { MemoryVectorStore } from 'langchain/vectorstores/memory';

loadEnv({ override: true });
if (!existsSync('.env') && existsSync('.env.example')) {
  console.warn(
    'server/.env was not found. Create it from .env.example and set valid OpenAI values.'
  );
}

const OPENAI_API_KEY =
  process.env.OPENAI_API_KEY;
const EMBEDDING_MODEL =
  process.env.EMBEDDING_MODEL || 'text-embedding-3-small';
const CHAT_MODEL = process.env.CHAT_MODEL || 'gpt-4o-mini';

if (!OPENAI_API_KEY) {
  console.warn(
    'No OpenAI key found. Set OPENAI_API_KEY in server/.env.'
  );
}

const hasUsableOpenAIKey = () =>
  Boolean(
    OPENAI_API_KEY &&
      OPENAI_API_KEY !== 'your_openai_api_key' &&
      !OPENAI_API_KEY.startsWith('your_')
  );

let vectorStore = null;

const getChatModel = () => {
  if (!hasUsableOpenAIKey()) return null;
  return new ChatOpenAI({
    model: CHAT_MODEL,
    apiKey: OPENAI_API_KEY,
  });
};

const getEmbeddings = () => {
  if (!hasUsableOpenAIKey()) return null;
  return new OpenAIEmbeddings({
    model: EMBEDDING_MODEL,
    apiKey: OPENAI_API_KEY,
  });
};

const getMessageText = (content) => {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';

  return content
    .map((part) => {
      if (typeof part === 'string') return part;
      if (part && typeof part === 'object' && 'text' in part) return part.text;
      return '';
    })
    .join('')
    .trim();
};

const mapProviderError = (error, operation) => {
  const status = Number(error?.status) || 500;
  const code = String(error?.code || error?.error?.code || '').toLowerCase();
  const message = String(error?.message || error?.error?.message || '');
  const lcErrorCode = String(error?.lc_error_code || '').toUpperCase();

  if (status === 401 || code === 'invalid_api_key') {
    return {
      status: 401,
      body: {
        error:
          'OpenAI authentication failed. Check OPENAI_API_KEY in server/.env and restart the server.',
      },
    };
  }

  if (
    status === 429 ||
    code === 'insufficient_quota' ||
    lcErrorCode === 'MODEL_RATE_LIMIT' ||
    /insufficient quota/i.test(message)
  ) {
    return {
      status: 429,
      body: {
        error:
          'OpenAI quota/rate limit exceeded. Add billing/credits or use a key with available quota, then retry.',
        operation,
      },
    };
  }

  if (status === 400) {
    return {
      status: 400,
      body: {
        error:
          'OpenAI request was rejected (model or request parameters). Check EMBEDDING_MODEL/CHAT_MODEL values.',
      },
    };
  }

  return {
    status: 500,
    body: {
      error: `Failed to ${operation}.`,
    },
  };
};

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, 'uploads/');
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, `${uniqueSuffix}-${file.originalname}`);
  },
});

const upload = multer({ storage: storage });

const app = express();
app.use(cors());

app.get('/', (req, res) => {
  return res.json({ status: 'All Good!' });
});

app.post('/upload/pdf', upload.single('pdf'), async (req, res) => {
  try {
    const embeddings = getEmbeddings();
    if (!embeddings) {
      return res.status(500).json({
        error:
          'OPENAI_API_KEY is missing or placeholder. Set a real key in server/.env and restart the server.',
      });
    }

    if (!req.file?.path) {
      return res.status(400).json({ error: 'No PDF file uploaded.' });
    }

    const loader = new PDFLoader(req.file.path);
    const docs = await loader.load();
    const splitter = new CharacterTextSplitter({
      chunkSize: 1000,
      chunkOverlap: 150,
    });
    const splitDocs = await splitter.splitDocuments(docs);

    if (!vectorStore) {
      vectorStore = await MemoryVectorStore.fromDocuments(splitDocs, embeddings);
    } else {
      await vectorStore.addDocuments(splitDocs);
    }

    return res.json({
      message: 'uploaded',
      chunksIndexed: splitDocs.length,
    });
  } catch (error) {
    console.error('Failed to process uploaded PDF:', error);
    const mapped = mapProviderError(error, 'process uploaded PDF');
    return res.status(mapped.status).json(mapped.body);
  }
});

app.get('/chat', async (req, res) => {
  try {
    const userQuery = String(req.query.message || '').trim();

    if (!userQuery) {
      return res.status(400).json({ error: 'Query parameter "message" is required.' });
    }
    const chatModel = getChatModel();
    if (!chatModel) {
      return res.status(500).json({
        error:
          'OPENAI_API_KEY is missing or placeholder. Set a real key in server/.env and restart the server.',
      });
    }
    if (!vectorStore) {
      return res.status(400).json({
        error: 'No PDF is indexed yet. Upload a PDF before chatting.',
      });
    }

    const retriever = vectorStore.asRetriever({ k: 2 });
    const result = await retriever.invoke(userQuery);

    const SYSTEM_PROMPT = `
You are a helpful AI assistant. Answer the user based only on the supplied PDF context.
If the answer is not present in the context, say that clearly.

Context:
${JSON.stringify(result)}
`;

    const chatResult = await chatModel.invoke([
      new SystemMessage(SYSTEM_PROMPT),
      new HumanMessage(userQuery),
    ]);

    return res.json({
      message: getMessageText(chatResult.content),
      docs: result,
    });
  } catch (error) {
    console.error('Failed to answer chat request:', error);
    const mapped = mapProviderError(error, 'process chat request');
    return res.status(mapped.status).json(mapped.body);
  }
});

app.listen(8000, () => console.log(`Server started on PORT:${8000}`));
