# Contributing to AetherMusic

Thanks for contributing! Issues and pull requests are welcome in English or Traditional Chinese.

## Report an issue

Search existing issues first. Include the app version, OS and device, whether the source is local or cloud, steps to reproduce, and expected versus actual behavior. Screenshots or logs can help; remove account details, tokens, private paths and personal data before sharing.

## Develop and test

The cross-platform workflow uses Node.js 22 and stable Rust. Set up the Tauri v2 prerequisites for your platform, clone the repository, then run `npm ci`. `npm start` starts the Tauri development app. `npm test` runs the frontend unit tests and `npm run build` builds the TypeScript/Vite frontend. See the cross-platform workflow for platform-specific setup.

## Pull requests

Keep changes focused. Describe what changed and why, link the issue if applicable, and list the checks and manual tests performed, including OS and device. For playback changes, test the relevant local or cloud source, transitions and playback state. Include screenshots for visible changes where useful. Do not commit credentials, private configuration or personal media.

## 繁體中文

歡迎以英文或繁體中文提交問題和 Pull Request

回報前請搜尋既有問題並提供版本和重現步驟

請說明作業系統和裝置以及本機或雲端音源

分享截圖和日誌前請移除帳號憑證及個人資料

開發和測試方式請參考上方與跨平台工作流程

請說明變更原因及執行過的檢查與手動測試

播放變更請測試受影響音源和播放狀態
