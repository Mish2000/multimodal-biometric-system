import { LANGUAGES, type Language } from '../../shared/bridge'
import { changeWholeWindow } from './frame/wholeWindow'
import { useSession } from './session'
import { TEXTS } from './texts'
import { Segmented } from './ui/Segmented'

// The language of the screens before sign-in (H31), at the end of their top line: each language named in itself, as
// large products show it, in a segmented control (Light Table 3, flow 6, 2026-12-02). The words change with the whole
// window (frame/wholeWindow.ts); the choice is saved in the account at registration or sign-in.
export function LanguageSwitch() {
  const { language, chooseLanguage, t } = useSession()
  return (
    <Segmented className="seg--small language-switch" label={t.language} value={language}
      options={LANGUAGES.map((option) => ({ value: option, label: TEXTS[option].languageName, lang: option }))}
      onChange={(next: Language, origin) => changeWholeWindow('language', () => chooseLanguage(next), origin)} />
  )
}
