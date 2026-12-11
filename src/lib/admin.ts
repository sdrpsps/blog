import { BlogError, draftSchema } from './blog';

export function assertFormOrigin(request: Request) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) {
    return new Response('无法验证此次表单提交。', { status: 403 });
  }
}

export function draftForm(form: FormData) {
  return {
    slug: String(form.get('slug') ?? ''),
    title: String(form.get('title') ?? ''),
    summary: String(form.get('summary') ?? ''),
    tags: String(form.get('tags') ?? ''),
    cover: String(form.get('cover') ?? ''),
    markdown: String(form.get('markdown') ?? ''),
  };
}

export function validateDraftForm(values: ReturnType<typeof draftForm>) {
  return draftSchema.safeParse({
    ...values,
    cover: values.cover.trim() || null,
    tags: values.tags.split(/[,，]/).map(tag => tag.trim()).filter(Boolean),
  });
}

export function adminProblem(error: unknown) {
  if (error instanceof BlogError) return { status: error.status, message: error.message };
  console.error('Admin operation failed:', error instanceof Error ? error.name : 'unknown');
  return { status: 500, message: '暂时无法保存，请稍后重试。' };
}
