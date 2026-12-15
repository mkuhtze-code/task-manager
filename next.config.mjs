/** @type {import('next').NextConfig} */
const nextConfig = {
  basePath: '/app',
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [{ key: 'Service-Worker-Allowed', value: '/app' }],
      },
    ];
  },
  webpack: (config) => {
    config.resolve.alias = config.resolve.alias || {};
    config.resolve.alias['@'] = process.cwd();
    return config;
  },
};

export default nextConfig;
