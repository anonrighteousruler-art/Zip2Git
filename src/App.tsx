/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useRef, useEffect, ChangeEvent } from 'react';
import { GitHubUploader, RepoConfig } from './lib/github';
import { analyzeZipAndGenerateMetadata, AIResult } from './lib/ai';
import { CodeSandboxUploader } from './lib/codesandbox';
import { Terminal, Upload, Github, Key, CheckCircle, AlertTriangle, Settings, FolderGit2, Loader2, ExternalLink, Sparkles, Link } from 'lucide-react';

export default function App() {
  const [token, setToken] = useState('');
  const [repoName, setRepoName] = useState('');
  const [description, setDescription] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [autoMagic, setAutoMagic] = useState(false);
  const [deployMode, setDeployMode] = useState<'github' | 'sandbox'>('github');
  
  const [logs, setLogs] = useState<string[]>([]);
  const [isDeploying, setIsDeploying] = useState(false);
  const [deployResult, setDeployResult] = useState<{repoUrl: string, pagesUrl: string} | null>(null);
  const [error, setError] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const logsEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const savedToken = localStorage.getItem('github_pat');
    if (savedToken) setToken(savedToken);
    const savedRepoName = localStorage.getItem('repo_name');
    if (savedRepoName) setRepoName(savedRepoName);
    const savedDescription = localStorage.getItem('description');
    if (savedDescription) setDescription(savedDescription);
    const savedIsPrivate = localStorage.getItem('is_private');
    if (savedIsPrivate !== null) setIsPrivate(savedIsPrivate === 'true');
  }, []);

  useEffect(() => {
    localStorage.setItem('repo_name', repoName);
  }, [repoName]);

  useEffect(() => {
    localStorage.setItem('description', description);
  }, [description]);

  useEffect(() => {
    localStorage.setItem('is_private', String(isPrivate));
  }, [isPrivate]);

  useEffect(() => {
    if (logsEndRef.current) {
      logsEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs]);

  const handleTokenChange = (e: ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setToken(val);
    localStorage.setItem('github_pat', val);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const selectedFiles = Array.from(e.target.files) as File[];
      setFiles(selectedFiles);
      if (!repoName && !autoMagic) {
        const name = selectedFiles[0].name.split('.')[0].replace(/[^a-zA-Z0-9-_]/g, '-');
        setRepoName(name);
      }
    }
  };

  const log = (msg: string) => {
    setLogs(prev => [...prev, `[${new Date().toLocaleTimeString()}] ${msg}`]);
  };

  const handleDeploy = async () => {
    if (deployMode === 'github' && !token) {
      setError('GitHub Personal Access Token is required.');
      return;
    }
    if (!autoMagic && !repoName) {
      setError('Project name is required.');
      return;
    }
    if (files.length === 0) {
      setError('Please select files to upload.');
      return;
    }

    setError('');
    setLogs([]);
    setDeployResult(null);
    setIsDeploying(true);

    try {
      let finalRepoName = repoName;
      let finalDescription = description;
      let generatedReadme = undefined;
      let scaffoldedFiles = undefined;

      // If it's a single file, we might want to scaffold it
      if (autoMagic || (files.length === 1 && !files[0].name.endsWith('.zip'))) {
        log(`Analyzing ${files[0].name}...`);
        const aiResult = await analyzeZipAndGenerateMetadata(files[0], log);
        finalRepoName = aiResult.repoName.replace(/[^a-zA-Z0-9-_]/g, '-').toLowerCase();
        finalDescription = aiResult.description;
        generatedReadme = aiResult.readmeContent;
        scaffoldedFiles = aiResult.scaffoldedFiles;
      }

      if (deployMode === 'github') {
        const uploader = new GitHubUploader(token, log);
        const result = await uploader.deployFiles(files, {
          name: finalRepoName,
          description: finalDescription,
          isPrivate,
          readmeContent: generatedReadme,
          scaffoldedFiles
        });
        setDeployResult(result);
      } else {
        // CodeSandbox Quick Share
        log('Preparing CodeSandbox deployment...');
        const sandboxUrl = await deployToCodeSandbox(files[0], finalRepoName, log, scaffoldedFiles);
        setDeployResult({ repoUrl: sandboxUrl, pagesUrl: sandboxUrl });
        log('Quick Share complete! 🚀');
      }
    } catch (err: any) {
      setError(err.message || 'An unknown error occurred.');
      log(`ERROR: ${err.message}`);
    } finally {
      setIsDeploying(false);
    }
  };

  const deployToCodeSandbox = async (file: File, name: string, log: (m: string) => void, scaffoldedFiles?: { [path: string]: string }) => {
    log('Bundling files for CodeSandbox...');
    const uploader = new CodeSandboxUploader(log);
    const url = await uploader.deploy(file, scaffoldedFiles);
    return url;
  };

  return (
    <div className="min-h-screen pb-20 relative z-10">
      {/* Header */}
      <header className="px-6 py-5 border-b border-border-main bg-gradient-to-b from-accent/5 to-transparent flex items-center justify-between flex-wrap gap-3">
        <div className="font-orbitron font-black text-xl tracking-widest text-accent drop-shadow-[0_0_20px_rgba(0,255,224,0.4)]">
          LANE 1 <span className="text-text-dim font-normal text-xs block tracking-[0.3em] mt-0.5 drop-shadow-none">// ZIP TO GITHUB</span>
        </div>
        <div className="flex items-center gap-3 font-mono text-xs text-text-dim">
          <span className={`w-2 h-2 rounded-full ${token ? 'bg-accent' : 'bg-accent3 animate-pulse'}`}></span>
          <span>{token ? 'AUTH READY' : 'NO TOKEN'}</span>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-8">
        
        {/* Deployment Mode Toggle */}
        <div className="mb-6">
          <div className="font-mono text-[0.65rem] tracking-[0.3em] text-accent2 uppercase mb-2 pl-0.5">
            // DEPLOYMENT TARGET
          </div>
          <div className="flex bg-bg3 border border-border-main rounded-md p-1">
            <button
              onClick={() => setDeployMode('github')}
              className={`flex-1 py-2 text-sm font-bold rounded-sm transition-all flex items-center justify-center gap-2 ${deployMode === 'github' ? 'bg-accent/20 text-accent shadow-[0_0_10px_rgba(0,255,224,0.2)]' : 'text-text-dim hover:text-text-main'}`}
            >
              <Github size={16} /> GitHub Repo + Pages
            </button>
            <button
              onClick={() => setDeployMode('sandbox')}
              className={`flex-1 py-2 text-sm font-bold rounded-sm transition-all flex items-center justify-center gap-2 ${deployMode === 'sandbox' ? 'bg-accent2/20 text-accent2 shadow-[0_0_10px_rgba(123,76,255,0.2)]' : 'text-text-dim hover:text-text-main'}`}
            >
              <Sparkles size={16} /> Quick Share (No Auth)
            </button>
          </div>
        </div>

        {/* Token Section */}
        {deployMode === 'github' && (
          <div className="mb-6 animate-in fade-in slide-in-from-top-2 duration-300">
            <div className="font-mono text-[0.65rem] tracking-[0.3em] text-accent2 uppercase mb-2 pl-0.5">
              // AUTHENTICATION
            </div>
            <div className="bg-bg2 border border-border-main rounded-lg p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
              <label className="block text-sm text-accent mb-2 font-semibold tracking-wide flex items-center gap-2">
                <Key size={16} /> GitHub Personal Access Token
              </label>
              <input
                type="password"
                value={token}
                onChange={handleTokenChange}
                placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                className="w-full bg-bg3 border border-border-main rounded-md text-text-main font-mono text-sm px-3 py-2.5 outline-none focus:border-accent focus:ring-2 focus:ring-accent/10 transition-all"
              />
              <div className="mt-2 text-xs text-text-dim font-mono">
                Needs 'repo' scope. <a href="https://github.com/settings/tokens/new" target="_blank" rel="noreferrer" className="text-accent hover:underline">Create one here</a>.
              </div>
            </div>
          </div>
        )}

        {/* AI Auto-Magic Toggle */}
        <div className="mb-6">
          <div 
            className={`border rounded-lg p-4 flex items-center justify-between cursor-pointer transition-colors ${autoMagic ? 'bg-gradient-to-r from-accent2/20 to-accent/20 border-accent2/50' : 'bg-bg2 border-border-main hover:border-accent/50'}`}
            onClick={() => setAutoMagic(!autoMagic)}
          >
            <div className="flex items-center gap-3">
              <div className={`p-2 rounded-full transition-colors ${autoMagic ? 'bg-accent2 text-white shadow-[0_0_15px_rgba(123,76,255,0.5)]' : 'bg-bg3 text-text-dim'}`}>
                <Sparkles size={20} />
              </div>
              <div>
                <h3 className={`text-sm font-bold tracking-wide transition-colors ${autoMagic ? 'text-text-main' : 'text-text-dim'}`}>AI Auto-Setup Mode</h3>
                <p className="text-xs text-text-dim font-mono mt-0.5">Automatically name repo, write description, and generate README</p>
              </div>
            </div>
            <div className={`w-12 h-6 rounded-full relative transition-colors ${autoMagic ? 'bg-accent2' : 'bg-bg3 border border-border-main'}`}>
              <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${autoMagic ? 'left-7' : 'left-1'}`}></div>
            </div>
          </div>
        </div>

        {/* Repo Settings */}
        <div className={`mb-6 transition-opacity ${autoMagic ? 'opacity-50 pointer-events-none' : 'opacity-100'}`}>
          <div className="font-mono text-[0.65rem] tracking-[0.3em] text-accent2 uppercase mb-2 pl-0.5">
            // REPOSITORY TARGET
          </div>
          <div className="bg-bg2 border border-border-main rounded-lg p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm text-accent mb-2 font-semibold tracking-wide flex items-center gap-2">
                  <FolderGit2 size={16} /> Repository Name
                </label>
                <input
                  type="text"
                  value={autoMagic ? '' : repoName}
                  disabled={autoMagic}
                  onChange={(e) => setRepoName(e.target.value.replace(/[^a-zA-Z0-9-_]/g, '-'))}
                  placeholder={autoMagic ? '✨ AI will generate name' : 'my-awesome-app'}
                  className="w-full bg-bg3 border border-border-main rounded-md text-text-main font-mono text-sm px-3 py-2.5 outline-none focus:border-accent focus:ring-2 focus:ring-accent/10 transition-all disabled:text-accent2 disabled:placeholder-accent2/70"
                />
              </div>
              <div className="pointer-events-auto">
                <label className="block text-sm text-accent mb-2 font-semibold tracking-wide flex items-center gap-2">
                  <Settings size={16} /> Visibility
                </label>
                <div className="flex bg-bg3 border border-border-main rounded-md p-1">
                  <button
                    onClick={() => setIsPrivate(false)}
                    className={`flex-1 py-1.5 text-sm font-semibold rounded-sm transition-colors ${!isPrivate ? 'bg-accent/20 text-accent' : 'text-text-dim hover:text-text-main'}`}
                  >
                    Public
                  </button>
                  <button
                    onClick={() => setIsPrivate(true)}
                    className={`flex-1 py-1.5 text-sm font-semibold rounded-sm transition-colors ${isPrivate ? 'bg-accent2/20 text-accent2' : 'text-text-dim hover:text-text-main'}`}
                  >
                    Private
                  </button>
                </div>
              </div>
            </div>
            <div className="mt-4">
              <label className="block text-sm text-accent mb-2 font-semibold tracking-wide">
                Description (Optional)
              </label>
              <input
                type="text"
                value={autoMagic ? '' : description}
                disabled={autoMagic}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={autoMagic ? '✨ AI will generate description' : 'A cool app built with AI'}
                className="w-full bg-bg3 border border-border-main rounded-md text-text-main font-mono text-sm px-3 py-2.5 outline-none focus:border-accent focus:ring-2 focus:ring-accent/10 transition-all disabled:text-accent2 disabled:placeholder-accent2/70"
              />
            </div>
          </div>
        </div>

        {/* File Upload */}
        <div className="mb-6">
          <div className="font-mono text-[0.65rem] tracking-[0.3em] text-accent2 uppercase mb-2 pl-0.5">
            // PAYLOAD
          </div>

          <div 
            className={`bg-bg2 border-2 border-dashed rounded-lg p-8 text-center transition-colors ${files.length > 0 ? 'border-accent bg-accent/5' : 'border-border-main hover:border-accent/50'}`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                const droppedFiles = Array.from(e.dataTransfer.files) as File[];
                setFiles(droppedFiles);
                if (!repoName && !autoMagic) setRepoName(droppedFiles[0].name.split('.')[0].replace(/[^a-zA-Z0-9-_]/g, '-'));
              }
            }}
          >
            <input
              type="file"
              accept=".zip,.json,.yaml,.yml,.md,.txt"
              className="hidden"
              ref={fileInputRef}
              onChange={handleFileChange}
              multiple
              // @ts-ignore
              webkitdirectory="true"
              directory="true"
            />
            
            {files.length > 0 ? (
              <div className="flex flex-col items-center">
                <div className="w-16 h-16 rounded-full bg-accent/20 flex items-center justify-center mb-4 text-accent">
                  <CheckCircle size={32} />
                </div>
                <h3 className="text-lg font-bold text-accent mb-1">{files.length} file(s) selected</h3>
                <p className="text-text-dim font-mono text-sm mb-4">{(files.reduce((acc, f) => acc + f.size, 0) / 1024 / 1024).toFixed(2)} MB</p>
                <button 
                  onClick={() => fileInputRef.current?.click()}
                  className="text-xs font-bold tracking-wider text-accent2 hover:text-accent transition-colors"
                >
                  CHANGE FILES
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center cursor-pointer" onClick={() => fileInputRef.current?.click()}>
                <div className="w-16 h-16 rounded-full bg-bg3 border border-border-main flex items-center justify-center mb-4 text-text-dim">
                  <Upload size={32} />
                </div>
                <h3 className="text-lg font-bold text-text-main mb-1">Select Files/Folders</h3>
                <p className="text-text-dim text-sm">Click to browse or drag and drop here</p>
                <p className="text-[10px] text-text-dim/50 mt-2 font-mono">Multiple files or directories supported</p>
              </div>
            )}
          </div>
        </div>

        {/* Action */}
        <button
          onClick={handleDeploy}
          disabled={isDeploying || (deployMode === 'github' && !token) || (!autoMagic && !repoName) || files.length === 0}
          className={`w-full bg-gradient-to-br from-accent2 to-[#5a2eff] hover:from-[#8a5cff] hover:to-[#6b3fff] disabled:opacity-50 disabled:cursor-not-allowed text-white font-rajdhani font-bold text-lg tracking-widest py-4 rounded-lg transition-all shadow-[0_0_20px_rgba(123,76,255,0.3)] hover:shadow-[0_0_30px_rgba(123,76,255,0.5)] flex items-center justify-center gap-3 ${deployMode === 'sandbox' ? 'from-accent to-accent2' : ''}`}
        >
          {isDeploying ? (
            <><Loader2 className="animate-spin" /> DEPLOYING...</>
          ) : deployMode === 'github' ? (
            <><Github /> CREATE REPO & UPLOAD</>
          ) : (
            <><Sparkles /> GENERATE LIVE URL</>
          )}
        </button>

        {/* Error */}
        {error && (
          <div className="mt-6 bg-accent3/10 border border-accent3/30 rounded-lg p-4 flex items-start gap-3">
            <AlertTriangle className="text-accent3 shrink-0 mt-0.5" size={20} />
            <div>
              <h4 className="text-accent3 font-bold text-sm tracking-wide mb-1">DEPLOYMENT FAILED</h4>
              <p className="text-text-main text-sm">{error}</p>
            </div>
          </div>
        )}

        {/* Success */}
        {deployResult && (
          <div className="mt-6 bg-accent/10 border border-accent/30 rounded-lg p-6 text-center">
            <div className="w-12 h-12 rounded-full bg-accent/20 flex items-center justify-center mx-auto mb-3 text-accent">
              <CheckCircle size={24} />
            </div>
            <h4 className="text-accent font-bold text-lg tracking-wide mb-2">DEPLOYMENT SUCCESSFUL</h4>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mt-4">
              <a 
                href={deployResult.repoUrl} 
                target="_blank" 
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-2 text-bg bg-accent hover:bg-white font-bold px-6 py-2.5 rounded-md transition-colors"
              >
                {deployMode === 'github' ? 'View on GitHub' : 'View Sandbox'} <ExternalLink size={16} />
              </a>
              <a 
                href={deployResult.pagesUrl} 
                target="_blank" 
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-2 text-accent bg-accent/10 hover:bg-accent/20 border border-accent/30 font-bold px-6 py-2.5 rounded-md transition-colors"
              >
                {deployMode === 'github' ? 'Open Live Site' : 'Open Editor'} <ExternalLink size={16} />
              </a>
            </div>
            <p className="text-text-dim text-xs mt-4 font-mono">
              {deployMode === 'github' ? 'Note: GitHub Pages may take 1-2 minutes to build and go live.' : 'Note: CodeSandbox will automatically install dependencies and start the dev server.'}
            </p>
          </div>
        )}

        {/* Logs */}
        {logs.length > 0 && (
          <div className="mt-8">
            <div className="font-mono text-[0.65rem] tracking-[0.3em] text-accent2 uppercase mb-2 pl-0.5 flex items-center gap-2">
              <Terminal size={12} /> TERMINAL OUTPUT
            </div>
            <div className="bg-bg3 border border-border-main rounded-lg p-4 font-mono text-xs text-text-dim h-64 overflow-y-auto">
              {logs.map((log, i) => (
                <div key={i} className="mb-1 leading-relaxed">
                  {log.includes('ERROR') ? (
                    <span className="text-accent3">{log}</span>
                  ) : log.includes('complete') || log.includes('created') || log.includes('AI generated') ? (
                    <span className="text-accent">{log}</span>
                  ) : (
                    log
                  )}
                </div>
              ))}
              <div ref={logsEndRef} />
            </div>
          </div>
        )}

      </main>
    </div>
  );
}
