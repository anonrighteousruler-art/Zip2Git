import JSZip from 'jszip';

export interface RepoConfig {
  name: string;
  description: string;
  isPrivate: boolean;
  readmeContent?: string;
  scaffoldedFiles?: { [path: string]: string };
}

export class GitHubUploader {
  private token: string;
  private log: (msg: string) => void;

  constructor(token: string, log: (msg: string) => void) {
    this.token = token;
    this.log = log;
  }

  private async request(endpoint: string, options: RequestInit = {}) {
    const res = await fetch(`https://api.github.com${endpoint}`, {
      ...options,
      headers: {
        'Authorization': `Bearer ${this.token}`,
        'Accept': 'application/vnd.github.v3+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });
    
    if (!res.ok) {
      let errMessage = res.statusText;
      try {
        const err = await res.json();
        errMessage = err.message || errMessage;
      } catch (e) {
        // Ignore JSON parse error
      }
      throw new Error(`GitHub API Error (${res.status}): ${errMessage}`);
    }
    
    return res.json();
  }

  async deployFiles(files: File[], repoConfig: RepoConfig): Promise<{ repoUrl: string, pagesUrl: string }> {
    this.log(`Starting deployment for ${repoConfig.name}...`);
    
    // 1. Get User
    this.log('Authenticating with GitHub...');
    const user = await this.request('/user');
    const owner = user.login;
    this.log(`Authenticated as ${owner}`);

    // 2. Create Repo
    this.log(`Creating repository ${repoConfig.name}...`);
    const repo = await this.request('/user/repos', {
      method: 'POST',
      body: JSON.stringify({
        name: repoConfig.name,
        description: repoConfig.description,
        private: repoConfig.isPrivate,
        auto_init: true, // Creates initial commit with README
      })
    });
    this.log(`Repository created: ${repo.html_url}`);

    // 3. Prepare Files
    let tree: { path: string; mode: string; type: string; sha: string }[] = [];

    if (repoConfig.scaffoldedFiles) {
      this.log('Using AI-scaffolded files...');
      const filePaths = Object.keys(repoConfig.scaffoldedFiles);
      
      for (const path of filePaths) {
        let content = repoConfig.scaffoldedFiles[path];
        
        // Inject base path for GitHub Pages if it's a vite config
        if (path.match(/vite\.config\.(ts|js)$/) && !content.includes('base:')) {
          this.log(`Injecting GitHub Pages base path into ${path}...`);
          content = content.replace(/(defineConfig\s*\(\s*\{)/, `$1\n  base: '/${repo.name}/',`);
        }

        const blob = await this.request(`/repos/${owner}/${repo.name}/git/blobs`, {
          method: 'POST',
          body: JSON.stringify({
            content,
            encoding: 'utf-8'
          })
        });

        tree.push({
          path,
          mode: '100644',
          type: 'blob',
          sha: blob.sha
        });
      }
    } else {
      this.log('Preparing files from upload...');
      const zip = new JSZip();
      for (const file of files) {
        // Handle directory structure if available (webkitRelativePath)
        // @ts-ignore
        const path = file.webkitRelativePath || file.name;
        zip.file(path, file);
      }
      
      // Filter out unnecessary files
      const zipEntries = Object.keys(zip.files)
        .filter(path => !zip.files[path].dir && !path.startsWith('__MACOSX') && !path.includes('.DS_Store'));
      
      this.log(`Found ${zipEntries.length} files.`);

      if (zipEntries.length === 0) {
        throw new Error("No valid files found.");
      }

      this.log('Uploading files to GitHub...');
      // Upload in chunks to avoid rate limits/browser hanging
      const chunkSize = 10;
      for (let i = 0; i < zipEntries.length; i += chunkSize) {
        const chunk = zipEntries.slice(i, i + chunkSize);
        
        const promises = chunk.map(async (path) => {
          const file = zip.files[path];
          
          let blob;
          // Intercept vite.config.ts to inject base path for GitHub Pages
          if (path.match(/vite\.config\.(ts|js)$/)) {
            let content = await file.async('string');
            if (!content.includes('base:')) {
              this.log(`Injecting GitHub Pages base path into ${path}...`);
              content = content.replace(/(defineConfig\s*\(\s*\{)/, `$1\n  base: '/${repo.name}/',`);
            }
            blob = await this.request(`/repos/${owner}/${repo.name}/git/blobs`, {
              method: 'POST',
              body: JSON.stringify({ content, encoding: 'utf-8' })
            });
          } else {
            const base64Content = await file.async('base64');
            blob = await this.request(`/repos/${owner}/${repo.name}/git/blobs`, {
              method: 'POST',
              body: JSON.stringify({ content: base64Content, encoding: 'base64' })
            });
          }

          return {
            path: path,
            mode: '100644',
            type: 'blob',
            sha: blob.sha
          };
        });
        
        const results = await Promise.all(promises);
        tree.push(...results);
        this.log(`Uploaded ${Math.min(i + chunkSize, zipEntries.length)}/${zipEntries.length} files...`);
      }
    }

    // 4. Get base tree
    this.log('Fetching base repository state...');
    let ref;
    for (let i = 0; i < 10; i++) {
      try {
        ref = await this.request(`/repos/${owner}/${repo.name}/git/refs/heads/${repo.default_branch}`);
        break;
      } catch (e: any) {
        if (e.message.includes('404') || e.message.includes('409')) {
          this.log(`Branch not ready yet, retrying... (${i + 1}/10)`);
          await new Promise(resolve => setTimeout(resolve, 2000));
        } else {
          throw e;
        }
      }
    }
    
    if (!ref) {
      throw new Error("Failed to fetch base repository state after multiple attempts. GitHub might be slow.");
    }

    const baseCommitSha = ref.object.sha;
    const baseCommit = await this.request(`/repos/${owner}/${repo.name}/git/commits/${baseCommitSha}`);
    const baseTreeSha = baseCommit.tree.sha;

    // Filter out existing README if we are providing a generated one
    if (repoConfig.readmeContent) {
      tree = tree.filter(t => t.path.toLowerCase() !== 'readme.md');
      
      this.log('Uploading AI-generated README.md...');
      const readmeBlob = await this.request(`/repos/${owner}/${repo.name}/git/blobs`, {
        method: 'POST',
        body: JSON.stringify({
          content: repoConfig.readmeContent,
          encoding: 'utf-8'
        })
      });
      
      tree.push({
        path: 'README.md',
        mode: '100644',
        type: 'blob',
        sha: readmeBlob.sha
      });
    }

    // Inject GitHub Actions Workflow for Pages
    this.log('Injecting GitHub Pages deployment workflow...');
    const workflowContent = `name: Deploy to GitHub Pages

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: "pages"
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout
        uses: actions/checkout@v4
      - name: Setup Node
        uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: 'npm'
      - name: Install dependencies
        run: npm ci
      - name: Build
        run: npm run build
      - name: Setup Pages
        uses: actions/configure-pages@v4
      - name: Upload artifact
        uses: actions/upload-pages-artifact@v3
        with:
          path: './dist'

  deploy:
    environment:
      name: github-pages
      url: \${{ steps.deployment.outputs.page_url }}
    needs: build
    runs-on: ubuntu-latest
    name: Deploy
    steps:
      - name: Deploy to GitHub Pages
        id: deployment
        uses: actions/deploy-pages@v4
`;
    const workflowBlob = await this.request(`/repos/${owner}/${repo.name}/git/blobs`, {
      method: 'POST',
      body: JSON.stringify({
        content: workflowContent,
        encoding: 'utf-8'
      })
    });
    tree.push({
      path: '.github/workflows/deploy.yml',
      mode: '100644',
      type: 'blob',
      sha: workflowBlob.sha
    });

    // 6. Create Tree
    this.log('Creating Git tree...');
    const newTree = await this.request(`/repos/${owner}/${repo.name}/git/trees`, {
      method: 'POST',
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: tree
      })
    });

    // 7. Create Commit
    this.log('Creating commit...');
    const newCommit = await this.request(`/repos/${owner}/${repo.name}/git/commits`, {
      method: 'POST',
      body: JSON.stringify({
        message: 'Initial commit from file deployment with GitHub Pages auto-deploy',
        tree: newTree.sha,
        parents: [baseCommitSha]
      })
    });

    // 8. Update Ref
    this.log('Updating repository branch...');
    await this.request(`/repos/${owner}/${repo.name}/git/refs/heads/${repo.default_branch}`, {
      method: 'PATCH',
      body: JSON.stringify({
        sha: newCommit.sha
      })
    });

    this.log('Deployment complete! 🎉 GitHub Pages will be live in ~2 minutes.');
    
    return {
      repoUrl: repo.html_url,
      pagesUrl: `https://${owner}.github.io/${repo.name}/`
    };
  }
}
