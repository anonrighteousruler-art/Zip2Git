import { GoogleGenAI, Type } from '@google/genai';
import JSZip from 'jszip';

export interface AIResult {
  repoName: string;
  description: string;
  readmeContent: string;
  scaffoldedFiles?: { [path: string]: string };
}

export async function analyzeZipAndGenerateMetadata(file: File, log: (msg: string) => void): Promise<AIResult> {
  const isZip = file.name.endsWith('.zip');
  
  if (isZip) {
    log('Analyzing ZIP contents with AI...');
    const zip = await JSZip.loadAsync(file);
    const fileNames = Object.keys(zip.files).filter(p => !zip.files[p].dir);
    
    let contextSnippet = '';
    
    // Try to find package.json or index.html for context
    const packageJsonPath = fileNames.find(p => p.endsWith('package.json'));
    const indexHtmlPath = fileNames.find(p => p.endsWith('index.html'));
    const readmePath = fileNames.find(p => p.toLowerCase().endsWith('readme.md'));

    if (packageJsonPath) {
      contextSnippet = await zip.files[packageJsonPath].async('string');
    } else if (indexHtmlPath) {
      const html = await zip.files[indexHtmlPath].async('string');
      contextSnippet = html.substring(0, 1500);
    } else if (readmePath) {
      const readme = await zip.files[readmePath].async('string');
      contextSnippet = readme.substring(0, 1500);
    }

    const prompt = `I am uploading a ZIP file to create a new GitHub repository.
    Here are the files included in the ZIP:
    ${fileNames.slice(0, 100).join('\n')}
    
    Here is a snippet of the main configuration or entry file to give you context:
    ${contextSnippet.substring(0, 1500)}
    
    Based on this, please generate:
    1. A suitable, catchy GitHub repository name (kebab-case, no spaces).
    2. A short, engaging description for the repository.
    3. A comprehensive, well-formatted README.md file content.`;

    return callAI(prompt, log);
  } else {
    log(`Scaffolding a new React project from ${file.name}...`);
    const content = await file.text();
    const extension = file.name.split('.').pop()?.toLowerCase();

    const prompt = `I have a single ${extension} file with the following content:
    ---
    ${content.substring(0, 5000)}
    ---
    
    Please scaffold a complete, modern React (Vite + TypeScript + Tailwind CSS) application that renders or uses this data in a beautiful, interactive way.
    
    Return:
    1. A suitable repository name (kebab-case).
    2. A short description.
    3. A README.md.
    4. A set of files for the project. You MUST include:
       - package.json (with necessary dependencies like lucide-react, framer-motion, etc.)
       - index.html
       - vite.config.ts
       - tailwind.config.js
       - postcss.config.js
       - src/main.tsx
       - src/App.tsx (this should be the core logic to render the data)
       - src/index.css (with tailwind imports)
       - src/data.${extension} (containing the original file content)
    
    Make the UI professional, responsive, and "AI-native" (dark mode, glassmorphism, etc.).`;

    return callAI(prompt, log, true);
  }
}

async function callAI(prompt: string, log: (msg: string) => void, includeFiles = false): Promise<AIResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is missing. Cannot use AI features.");
  }

  const ai = new GoogleGenAI({ apiKey });

  const properties: any = {
    repoName: { type: Type.STRING, description: 'A valid GitHub repository name (kebab-case)' },
    description: { type: Type.STRING, description: 'A short, catchy description for the repo' },
    readmeContent: { type: Type.STRING, description: 'Full markdown content for README.md' }
  };

  if (includeFiles) {
    properties.scaffoldedFiles = { 
      type: Type.OBJECT, 
      description: 'A map of file paths to their string content',
      additionalProperties: { type: Type.STRING }
    };
  }

  log('Waiting for AI response...');
  const response = await ai.models.generateContent({
    model: 'gemini-3-flash-preview',
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties,
        required: ['repoName', 'description', 'readmeContent']
      }
    }
  });

  if (!response.text) {
    throw new Error("AI returned an empty response.");
  }

  const result = JSON.parse(response.text);
  log(`AI generated project: ${result.repoName}`);
  return result;
}
