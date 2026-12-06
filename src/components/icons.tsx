// The app's icons: one set (Lucide, MIT, https://lucide.dev), drawn the same on every platform.
// Import icons from here rather than from lucide-react, so each idea keeps one picture everywhere.
// Size and stroke come from CSS (svg.lucide in styles.css): icons are 1.15em, so they follow the text size.
// Lucide marks every icon aria-hidden, so a button with only an icon needs an aria-label or title.
import { Star } from 'lucide-react';

export {
  ArrowLeft as BackIcon,
  ArrowLeftRight as SwapIcon,
  ArrowLeftToLine as ToLeftIcon,
  ArrowRightToLine as ToRightIcon,
  ArrowUpRight as ExternalIcon,
  Bell as BellIcon,
  Camera as CameraIcon,
  Check as CheckIcon,
  ChevronDown as ChevronDownIcon,
  ChevronLeft as ChevronLeftIcon,
  ChevronRight as ChevronRightIcon,
  ChevronUp as ChevronUpIcon,
  Circle as CircleIcon,
  CircleCheck as OwnedIcon,
  CircleHelp as HelpIcon,
  Columns2 as SplitIcon,
  Columns3 as ColumnsIcon,
  Contrast as PartOwnedIcon,
  CornerDownRight as SubItemIcon,
  Crown as CrownIcon,
  Dices as DiceIcon,
  Download as DownloadIcon,
  Eye as EyeIcon,
  Image as ImageIcon,
  LayoutGrid as GridIcon,
  LayersPlus as CollectionIcon,
  List as ListIcon,
  Map as MapIcon,
  Maximize2 as FocusIcon,
  Menu as MenuIcon,
  Minimize2 as UnfocusIcon,
  Ellipsis as MoreIcon,
  GitCompareArrows as CompareIcon,
  Pencil as EditIcon,
  Pin as PinIcon,
  Radiation as RadiationIcon,
  Redo2 as RedoIcon,
  RefreshCw as RefreshIcon,
  RotateCcw as FlipIcon,
  RotateCw as RotateIcon,
  Rows3 as DetailsIcon,
  Search as SearchIcon,
  Settings as SettingsIcon,
  ShoppingCart as CartIcon,
  SlidersHorizontal as AdvancedIcon,
  Square as CardViewIcon,
  Swords as SwordsIcon,
  Table2 as TableIcon,
  Tag as TagIcon,
  Trash2 as TrashIcon,
  TriangleAlert as WarnIcon,
  Undo2 as UndoIcon,
  Upload as UploadIcon,
  X as CloseIcon,
} from 'lucide-react';

/** Favorite / commander star: filled when on, outlined when off. */
export function StarIcon({ on = true }: { on?: boolean }) {
  return <Star className={on ? 'ico-fill' : undefined} />;
}

/** A small filled dot (unread marker). */
export function DotIcon() {
  return <svg className="lucide ico-dot" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6" fill="currentColor" /></svg>;
}
