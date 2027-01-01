<script lang="ts">
  import { renderAbc } from 'abcjs';

  const { source, onRendered }: { source: string; onRendered?: (value: string) => void } = $props();

  let invalid = $state(false);

  const preview = (target: HTMLDivElement) => {
    $effect(() => {
      const abc = source;
      const timer = setTimeout(() => {
        const narrow = target.clientWidth < 640;
        try {
          const tunes = renderAbc(target, abc, {
            responsive: 'resize',
            add_classes: true,
            staffwidth: narrow ? 340 : 760,
            wrap: { preferredMeasuresPerLine: narrow ? 2 : 4, minSpacing: 1.7, maxSpacing: 2.7 },
          });
          invalid = [
            (tunes[0].warnings?.length ?? 0) > 0,
            target.querySelector('.abcjs-notehead') === null,
          ].some(Boolean);
        } catch {
          invalid = true;
        }
        onRendered?.(invalid ? '' : abc);
      }, 200);
      return () => {
        clearTimeout(timer);
      };
    });
  };
</script>

<div class="overflow-x-auto rounded bg-white text-black">
  <div data-preview use:preview></div>
</div>
{#if invalid}
  <p role="status" class="text-destructive text-sm">
    譜面を正しく読み取れません。記譜を確認してください。
  </p>
{/if}
