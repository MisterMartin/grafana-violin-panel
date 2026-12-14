// Builds src/module.ts into dist/module.js as an AMD module, the format Grafana's
// plugin loader expects. React and the @grafana/* packages are provided by Grafana
// at runtime, so they are externals, not bundled.
const path = require('path');
const CopyWebpackPlugin = require('copy-webpack-plugin');
const pkg = require('./package.json');
const pluginJson = require('./src/plugin.json');

module.exports = (_env, argv) => {
  const dev = argv.mode === 'development';
  return {
    mode: dev ? 'development' : 'production',
    devtool: dev ? 'eval-source-map' : 'source-map',
    context: path.join(__dirname, 'src'),
    entry: { module: './module.ts' },
    externals: [
      'react',
      'react-dom',
      '@grafana/data',
      '@grafana/ui',
      '@grafana/runtime',
      '@emotion/css',
      '@emotion/react',
      'lodash',
      'rxjs',
    ],
    output: {
      clean: true,
      filename: '[name].js',
      path: path.resolve(__dirname, 'dist'),
      library: { type: 'amd' },
      publicPath: `public/plugins/${pluginJson.id}/`,
      uniqueName: pluginJson.id,
    },
    resolve: { extensions: ['.ts', '.tsx', '.js', '.jsx'] },
    module: {
      rules: [
        {
          test: /\.[tj]sx?$/,
          exclude: /node_modules/,
          use: {
            loader: 'swc-loader',
            options: {
              jsc: {
                target: 'es2018',
                parser: { syntax: 'typescript', tsx: true },
                transform: { react: { runtime: 'classic' } },
              },
            },
          },
        },
      ],
    },
    plugins: [
      new CopyWebpackPlugin({
        patterns: [
          {
            from: 'plugin.json',
            to: '.',
            transform: (content) => content.toString().replace('%VERSION%', pkg.version),
          },
          { from: '../README.md', to: '.' },
          { from: '../LICENSE', to: '.' },
          { from: 'img', to: 'img' },
        ],
      }),
    ],
  };
};
