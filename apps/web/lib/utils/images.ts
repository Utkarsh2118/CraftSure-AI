export function isOptimizedImageUrl(url: string): boolean {
  return /^(\/|https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\/)/i.test(url);
}
