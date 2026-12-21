'use strict';

const vscode = require('vscode');
const { limits, readOpenRaster } = require('./openraster');

const viewType = 'code-ora.viewer';

function activate(context) {
  const media = vscode.Uri.joinPath(context.extensionUri, 'media');
  const provider = {
    openCustomDocument(uri) {
      return { uri, dispose() {} };
    },

    async resolveCustomEditor(document, panel) {
      const webview = panel.webview;
      const template = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(media, 'viewer.html'));
      webview.options = { enableScripts: true, localResourceRoots: [media] };
      let data;
      let generation = 0;
      const messages = webview.onDidReceiveMessage(async message => {
        if (message?.type !== 'ready') return;
        const current = ++generation;
        data ??= loadDocument(document.uri);
        try {
          const { model, assets } = await data;
          if (current !== generation) return;
          const started = await webview.postMessage({ type: 'model', model, assets: assets.length });
          if (!started) return;
          for (const asset of assets) {
            if (current !== generation || !await webview.postMessage({ type: 'asset', asset })) return;
          }
        } catch (error) {
          if (current === generation) {
            await webview.postMessage({ type: 'error', message: error.message });
          }
        }
      });

      panel.onDidDispose(() => {
        generation++;
        messages.dispose();
        data = undefined;
      });

      const replacements = {
        csp: webview.cspSource,
        styles: webview.asWebviewUri(vscode.Uri.joinPath(media, 'viewer.css')).toString(),
        composite: webview.asWebviewUri(vscode.Uri.joinPath(media, 'composite.js')).toString(),
        script: webview.asWebviewUri(vscode.Uri.joinPath(media, 'viewer.js')).toString(),
      };
      webview.html = Buffer.from(template).toString('utf8').replace(
        /\{\{(csp|styles|composite|script)\}\}/g, (_, key) => replacements[key],
      );
    },
  };

  context.subscriptions.push(vscode.window.registerCustomEditorProvider(
    viewType, provider, { supportsMultipleEditorsPerDocument: true },
  ));
}

async function loadDocument(uri) {
  const { size } = await vscode.workspace.fs.stat(uri);
  if (size > limits.archive) throw new Error('Dosya 96 MiB arşiv sınırını aşıyor.');
  const data = await readOpenRaster(await vscode.workspace.fs.readFile(uri));
  data.model.name = uri.path.split('/').at(-1) || 'OpenRaster';
  return data;
}

exports.activate = activate;
