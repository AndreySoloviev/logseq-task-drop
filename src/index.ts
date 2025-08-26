import "@logseq/libs";

/**
 * Основная логика плагина:
 * - Слушаем изменения БД через logseq.DB.onChanged
 * - Реагируем только на операции изменения маркера задачи (txMeta.outlinerOp === 'set-marker')
 * - Если блок стал DONE — переносим его в конец списка своего родителя (сохраняем детей)
 * - Игнорируем перемещения, вызванные самим переносом (outlinerOp === 'move')
 */

type UnknownRecord = Record<string, unknown>;

function isDoneContent(content: string): boolean {
  // Поддержка классических маркеров и чекбоксов на всякий случай
  const trimmed = content.trim();
  if (/^DONE\b/.test(trimmed)) return true;
  if (/^\[x\]\s/i.test(trimmed)) return true;
  return false;
}

function isDoneByProperties(props: UnknownRecord | undefined): boolean {
  const marker = (props?.["marker"] ?? props?.["todo-state"]) as unknown as string | undefined;
  return typeof marker === "string" && marker.toUpperCase() === "DONE";
}

async function isBlockDone(uuid: string): Promise<boolean> {
  const block: any = await logseq.Editor.getBlock(uuid, { includeChildren: false });
  if (!block) return false;
  if (isDoneByProperties(block?.properties)) return true;
  if (typeof block.content === "string" && isDoneContent(block.content)) return true;
  return false;
}

async function getLastSibling(startUuid: string): Promise<any | null> {
  let cursor: any = await logseq.Editor.getBlock(startUuid, { includeChildren: false });
  if (!cursor) return null;
  // Идём по соседям вперёд, пока есть следующий
  let next: any = await logseq.Editor.getNextSiblingBlock(cursor.uuid);
  while (next) {
    cursor = next;
    next = await logseq.Editor.getNextSiblingBlock(cursor.uuid);
  }
  return cursor;
}

async function moveBlockToParentEnd(uuid: string): Promise<void> {
  const block: any = await logseq.Editor.getBlock(uuid, { includeChildren: false });
  if (!block) return;

  const lastSibling = await getLastSibling(uuid);
  if (!lastSibling) return;

  // Если уже последний — ничего не делаем
  if (lastSibling.uuid === uuid) return;

  await logseq.Editor.moveBlock(uuid, lastSibling.uuid, { before: false, children: true });
}

function registerDbListener(): void {
  logseq.DB.onChanged(async ({ blocks, txData, txMeta }: any) => {
    try {
      // Реагируем только на смену маркера
      if (txMeta?.outlinerOp !== "set-marker") return;

      for (const b of blocks as any[]) {
        try {
          const doneNow = await isBlockDone(b.uuid);
          if (!doneNow) continue;
          await moveBlockToParentEnd(b.uuid);
        } catch (err) {
          console.error("[task-drop] Ошибка обработки блока", b?.uuid, err);
        }
      }
    } catch (e) {
      console.error("[task-drop] Ошибка обработчика onChanged", e, { txData, txMeta });
    }
  });
}

function main(): void {
  registerDbListener();
}

logseq.ready().then(main).catch((e) => {
  console.error("[task-drop] Ошибка инициализации", e);
});


