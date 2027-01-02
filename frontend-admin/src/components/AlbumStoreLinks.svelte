<script lang="ts">
  import { Button } from '$components/ui/button/index.js';
  import type { StoreLinkDraft } from '$lib/api/album-form';

  type Props = {
    readonly links: readonly StoreLinkDraft[];
    readonly disabled: boolean;
    readonly messagesAt: (path: string) => readonly string[];
    readonly onEdit: (links: readonly StoreLinkDraft[], repositioned: boolean) => void;
  };
  const { links, disabled, messagesAt, onEdit }: Props = $props();
  const fields = [
    { key: 'label', label: '頒布先名', placeholder: '店舗名やサービス名' },
    { key: 'url', label: '頒布ページのURL', placeholder: 'https://' },
  ] as const;
  const move = (from: number, to: number): void => {
    const row = links[from];
    const others = links.filter((_, index) => index !== from);
    onEdit([...others.slice(0, to), row, ...others.slice(to)], true);
  };
</script>

<p class="text-muted-foreground text-sm">
  作品の頒布情報に、上から順に頒布先へのリンクを表示します。
</p>
{#each links as link, index (index)}
  <fieldset class="space-y-3 rounded-md border p-4" {disabled}>
    <legend class="px-1 text-sm">頒布先 {index + 1}</legend>
    {#each fields as field (field.key)}
      {@const path = `storeLinks[${String(index)}].${field.key}`}
      <div class="space-y-1">
        <label class="text-sm font-medium" for={path}>{field.label}</label>
        <input
          id={path}
          class="border-input bg-background w-full rounded-md border px-3 py-2"
          type="text"
          placeholder={field.placeholder}
          value={link[field.key]}
          aria-invalid={messagesAt(path).length > 0}
          oninput={(event) => {
            const value = event.currentTarget.value;
            onEdit(
              links.map((row, position) =>
                position === index ? { ...row, [field.key]: value } : row,
              ),
              false,
            );
          }}
        />
        {#each messagesAt(path) as message (message)}
          <p class="text-destructive text-sm" role="alert">{message}</p>
        {/each}
      </div>
    {/each}
    <div class="flex gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={index === 0}
        onclick={() => {
          move(index, index - 1);
        }}>上へ</Button
      >
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={index === links.length - 1}
        onclick={() => {
          move(index, index + 1);
        }}>下へ</Button
      >
      <Button
        type="button"
        size="sm"
        variant="outline"
        onclick={() => {
          onEdit(
            links.filter((_, position) => position !== index),
            true,
          );
        }}>外す</Button
      >
    </div>
  </fieldset>
{/each}
<Button
  type="button"
  size="sm"
  variant="outline"
  {disabled}
  onclick={() => {
    onEdit([...links, { label: '', url: '' }], false);
  }}>頒布先を追加する</Button
>
