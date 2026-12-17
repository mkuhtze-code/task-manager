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
};

export default nextConfig;
