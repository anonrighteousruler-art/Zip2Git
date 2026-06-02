import JSZip from 'jszip';

export interface SandboxFiles {
  [path: string]: {
    content: string;
    isBinary?: boolean;
  };
}

export class CodeSandboxUploader {
  private log: (msg: string) => void;

  constructor(log: (msg: string) => void) {
    this.log = log;
  }

  async deploy(zipFile: File, scaffoldedFiles?: { [path: string]: string }): Promise<string> {
    this.log('Preparing files for CodeSandbox...');
    
    const files: SandboxFiles = {};

    if (scaffoldedFiles) {
      this.log('Using AI-scaffolded files for sandbox...');
      for (const [path, content] of Object.entries(scaffoldedFiles)) {
        files[path] = { content };
      }
    } else {
      this.log('Reading ZIP file for sandbox...');
      const zip = await JSZip.loadAsync(zipFile);
      
      const zipEntries = Object.keys(zip.files)
        .filter(path => !zip.files[path].dir && !path.startsWith('__MACOSX') && !path.includes('.DS_Store'));

      // Check for common root
      let commonRoot = '';
      const firstPathParts = zipEntries[0]?.split('/');
      if (firstPathParts && firstPathParts.length > 1) {
        const potentialRoot = firstPathParts[0] + '/';
        const allShareRoot = zipEntries.every(path => path.startsWith(potentialRoot));
        if (allShareRoot) {
          commonRoot = potentialRoot;
        }
      }

      for (const path of zipEntries) {
        const file = zip.files[path];
        const finalPath = commonRoot ? path.substring(commonRoot.length) : path;
        
        // CodeSandbox API for "define" only supports text content easily.
        // For binary files, it's more complex. We'll try to read as string for now.
        // Most web projects are mostly text.
        const content = await file.async('string');
        files[finalPath] = { content };
      }
    }

    this.log('Creating sandbox on CodeSandbox...');
    
    // We use the "define" API which returns a parameters string to be used in a form or a direct link.
    // But we want a direct URL if possible.
    // Actually, we can POST to /api/v1/sandboxes/define?json=1 to get the sandbox_id.
    
    const response = await fetch('https://codesandbox.io/api/v1/sandboxes/define?json=1', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: JSON.stringify({ files }),
    });

    if (!response.ok) {
      throw new Error(`CodeSandbox API Error: ${response.statusText}`);
    }

    const data = await response.json();
    const sandboxId = data.sandbox_id;
    
    this.log('Sandbox created successfully!');
    return `https://codesandbox.io/s/${sandboxId}`;
  }
}
