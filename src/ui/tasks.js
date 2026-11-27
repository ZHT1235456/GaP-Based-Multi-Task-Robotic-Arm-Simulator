import sortingCover from '../assets/task-covers/sorting-six.png'
import foldingCover from '../assets/task-covers/folding.png'
import conveyorCover from '../assets/task-covers/conveyor-six.png'
import { NODES } from '../policy/simulation.js'
import { FOLD_NODES } from '../policy/folding.js'
import { LINE_NODES } from '../policy/conveyor.js'

export const TASKS = {
  conveyor:{
    title:'流水线分拣',action:'供料',family:'输送带工位',quantity:'按批上料',
    summary:'逐件定位，按形状或颜色送入料盒。',cover:conveyorCover,coverAlt:'输送带、工业夹爪与光电传感器',
    ready:'输送带就绪，开始供料后第一件将进入定位点',progress:'本批已入盒',total:6,nodes:{...NODES,...LINE_NODES},unit:'件',
    criterion:'本批要求的工件全部通过入盒复核',
    model:'上料器按任务数量备料，默认每类 3 件。来料依随机种子排序，有指定优先级时按优先级供料。抓取时传感器定位停带，抬起工件后复带。漏分件进入末端回收口，连续模式在批末自动换空盒。',
  },
  sorting: {
    title:'随机工件分拣', action:'分拣', family:'刚性工件', quantity:'随机布局',
    summary:'从混放的工件中识别目标，抓取入盒。', cover:sortingCover,
    coverAlt:'机械夹爪对准红色齿轮，台面放有六种不同形状与颜色的工件',
    ready:'工位就绪，等待开始分拣',
    progress:'已入盒', total:6, nodes:NODES, unit:'件',
    criterion:'任务指定的工件全部通过入盒复核', model:'六种形状与六种颜色交叉配料。初检以 20 mm 和 45° 量化工件位姿，定位块与三角板允许 10° 夹持偏角，恢复分支会近距复测。',
  },
  folding: {
    title:'短袖 T 恤折叠', action:'折叠', family:'柔性衣物', quantity:'3 次折叠',
    summary:'平铺起步，依次内折两侧、上翻下摆。', cover:foldingCover,
    coverAlt:'机械夹爪提起平铺的青色棉质短袖衣料',
    ready:'短袖已平铺，先从左侧袖口开始',
    progress:'已复核折数', total:3, nodes:FOLD_NODES, unit:'折',
    legend:'<span><i class="cloth-swatch"></i>短袖衣片</span><span><i class="crease-swatch"></i>当前折线</span>',
    criterion:'三次翻折均通过松爪后的几何复核', model:'平铺衣片采用折痕约束网格。布边初检分辨率为 22 mm，近距复测为 2 mm。捏取容差为 8 mm，折后平面对位容差为 12 mm。',
  },
}
