import { getRequestConfig } from 'next-intl/server';

export default getRequestConfig(async () => {
  // The vertical product is Brazilian-first; production can still override this explicitly.
  const locale = process.env.NEXT_PUBLIC_APP_LOCALE || 'pt-BR';

  let messages;
  try {
    messages = (await import(`../../messages/${locale}.json`)).default;
  } catch (error) {
    // Keep English as a safe fallback if a future locale dictionary is missing.
    messages = (await import(`../../messages/en.json`)).default;
  }

  return {
    locale,
    messages
  };
});
