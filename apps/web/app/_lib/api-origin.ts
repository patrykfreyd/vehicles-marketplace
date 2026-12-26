const localApiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export const API_URL =
  typeof window === 'undefined'
    ? process.env.API_URL || localApiUrl
    : (window as Window & { __VEHICLES_API_URL__?: string }).__VEHICLES_API_URL__ || localApiUrl;
