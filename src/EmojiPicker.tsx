import Picker, { EmojiStyle } from 'emoji-picker-react/cdn'
import portuguese from 'emoji-picker-react/data/emojis-pt'

const quickReactions = ['1f44d', '2764-fe0f', '1f602', '1f62e', '1f622', '1f64f']

export default function EmojiPicker({ reactions, onSelect }: { reactions: boolean; onSelect: (emoji: string) => void }) {
  return <Picker
    emojiData={portuguese}
    emojiStyle={EmojiStyle.NATIVE}
    lang="pt-BR"
    width="min(21rem, calc(100vw - 1rem))"
    height="min(22rem, calc(100dvh - 1rem))"
    autoFocusSearch={!reactions}
    reactionsDefaultOpen={reactions}
    reactions={quickReactions}
    previewConfig={{ showPreview: false }}
    labels={{
      searchPlaceholder: 'Buscar emoji',
      searchLabel: 'Buscar emoji',
      searchClear: 'Limpar busca',
      searchResults: 'Resultados',
      searchResultsNone: 'Nenhum emoji encontrado',
      searchResultsOne: 'Um emoji encontrado',
      searchResultsMany: '%n emojis encontrados',
      categoryNavigation: 'Categorias de emojis',
      reactions: 'Reações rápidas',
      expandReactions: 'Ver todos os emojis',
      loading: 'Carregando emojis…',
      loadingError: 'Não foi possível carregar os emojis',
      retryLoading: 'Tentar novamente',
      skinToneNeutral: 'Tom de pele padrão',
      skinToneLight: 'Tom de pele claro',
      skinToneMediumLight: 'Tom de pele médio claro',
      skinToneMedium: 'Tom de pele médio',
      skinToneMediumDark: 'Tom de pele médio escuro',
      skinToneDark: 'Tom de pele escuro',
    }}
    onEmojiClick={emoji => onSelect(emoji.emoji)}
    onReactionClick={emoji => onSelect(emoji.emoji)}
  />
}
