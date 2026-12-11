/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true,
  },

  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/.well-known/oauth-protected-resource",
          destination: "/api/well-known/oauth-protected-resource",
        },
        {
          source: "/.well-known/oauth-protected-resource/:path*",
          destination: "/api/well-known/oauth-protected-resource/:path*",
        },
        {
          source: "/.well-known/oauth-authorization-server",
          destination: "/api/well-known/oauth-authorization-server",
        },
        {
          source: "/.well-known/oauth-authorization-server/:path*",
          destination: "/api/well-known/oauth-authorization-server",
        },
        {
          source: "/.well-known/openid-configuration",
          destination: "/api/well-known/openid-configuration",
        },
        {
          source: "/.well-known/openid-configuration/:path*",
          destination: "/api/well-known/openid-configuration",
        },
      ],
    }
  },

  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
          },
        ],
      },
    ]
  },
}

export default nextConfig
