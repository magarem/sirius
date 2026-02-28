export const getSiteId = (context: any) => {
  const { cookie, request, query } = context;

  return (
    cookie.cms_site_context?.value ||  // 1. CMS (Cookie)
    request.headers.get("x-cms-site") || // 2. Site Controlado (Header)
    query.site                           // 3. Fallback (Query String)
  );
};