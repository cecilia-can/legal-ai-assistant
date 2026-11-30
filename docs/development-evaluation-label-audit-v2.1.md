# 开发集期望依据完整审核（v2.1，已应用至 v2.3）

## 审核范围与结论

审核对象为 `data/retrieval-evaluation/real-buy-sale-contract-v2.json` 中 `development` 切分的全部 49 道题：34 道正例与 15 道无答案题。

- **40 道可维持现状**：27 道正例的核心依据、13 道无答案题均与问题及当前知识库范围一致。
- **7 道正例须修正核心依据**：当前标签与条文主题不一致。
- **2 道无答案题须转为正例**：当前知识库已有直接依据。
- 审核结论已于本次确认后应用至数据集版本 `real-buy-sale-contract-v2.3-corpus-audited`；活动切片标签映射已全部通过。尚未使用该版本重新运行 embedding 检索评测。

法律条文的交叉核对使用了知识库原始法规与最高人民法院公布的《民法典》全文、合同编通则解释。相关条文可见：[民法典第五百九十八条至第六百二十八条](https://www.court.gov.cn/zixun/xiangqing/233181.html)、[民法典第一千零三十五条](https://www.court.gov.cn/zixun/xiangqing/233181.html)、[合同编通则解释](https://www.court.gov.cn/zixun/xiangqing/419382.html)。

## 必须修正的正例标签

| ID | 问题 | 当前核心依据 | 审核后的核心依据 | 理由 |
| --- | --- | --- | --- | --- |
| `cc-599-ownership-transfer` | 买卖合同中标的物的所有权一般在何时转移？ | 民法典第五百九十九条 | **民法典第二百二十四条** | 第五百九十九条是“有关单证和资料”的交付；动产所有权一般自交付时发生效力应对应第二百二十四条。 |
| `cc-600-delivery-obligation` | 出卖人应当如何履行交付标的物的义务？ | 民法典第六百条 | **民法典第五百九十八条** | 第六百条规定的是出卖具有知识产权标的物时知识产权归属；第五百九十八条直接规定交付标的物/提取单证及转移所有权的义务。 |
| `cc-605-transport-risk` | 出卖人把标的物交给承运人运输时，风险通常何时转移？ | 民法典第六百零五条 | **民法典第六百零七条** | 第六百零五条处理买受人原因导致迟延交付；第六百零七条处理交给承运人后的风险转移。 |
| `cc-606-delivery-documents` | 出卖人应按约定交付哪些与标的物有关的单证和资料？ | 民法典第六百零六条 | **民法典第五百九十九条** | 第六百零六条处理在途标的物风险；第五百九十九条直接规定按约定或交易习惯交付有关单证和资料。 |
| `cc-611-delivery-place` | 买卖合同没有约定交付地点或者约定不明确，标的物如何交付？ | 民法典第六百一十一条 | **民法典第六百零三条** | 第六百一十一条处理风险承担不影响违约责任；第六百零三条规定未约定交付地点时的运输/非运输标的交付规则。 |
| `cc-615-quality-noncompliance` | 交付的标的物不符合质量要求时，买受人可以依据什么规则主张责任？ | 民法典第六百一十五条 | **民法典第六百一十七条** | 第六百一十五条是质量要求；第六百一十七条直接规定买受人可依第五百八十二条至第五百八十四条请求承担违约责任。 |
| `cc-626-payment-time` | 买受人支付价款的时间没有约定时，应如何确定？ | 民法典第六百二十六条 | **民法典第六百二十八条** | 第六百二十六条处理价款数额和支付方式；第六百二十八条处理支付时间。 |

## 须由无答案题改为正例

| ID | 问题 | 当前标注 | 审核后建议 |
| --- | --- | --- | --- |
| `no-answer-personal-information` | 企业收集个人信息时需要取得哪些同意？ | `kind: no-answer`，无期望依据 | 改为 `kind: statute`；核心依据为 `cn-civil-code:2020-05-28` 的**第一千零三十五条**。该条规定处理个人信息须征得该自然人或者其监护人同意，法律、行政法规另有规定的除外，并将收集列入个人信息处理。 |
| `no-answer-labor-probation` | 劳动合同约定的试用期最长可以是多久？ | `kind: no-answer`，无期望依据 | 改为 `kind: statute`；核心依据为当前活动语料 `upload:中华人民共和国劳动合同法_20121228.docx` 的**第十九条**。该条按合同期限规定试用期上限，最长为六个月。 |

## 已核对、可维持的正例核心依据

### 法规与司法解释（10）

- `cc-509-full-performance` — 第五百零九条
- `cc-510-unclear-terms` — 第五百一十条
- `cc-563-termination` — 第五百六十三条
- `cc-577-breach-liability` — 第五百七十七条
- `cc-584-loss-compensation` — 第五百八十四条
- `cc-585-liquidated-damages` — 第五百八十五条
- `interpretation-65-reduce-liquidated-damages` — 合同编通则解释第六十五条
- `cc-621-inspection-notice` — 第六百二十一条
- `interpretation-26-invoice` — 合同编通则解释第二十六条
- `interpretation-52-termination-aftermath` — 合同编通则解释第五十二条

### 案例（7）

- `case-guiyang-payment-place` — 贵阳某电气有限公司案 / 裁判理由
- `case-chang-prevailing-party-venue` — 某昌公司案 / 裁判要旨
- `guiding-17-disclosure-defect` — 指导案例 17 号 / 裁判理由
- `guiding-107-fundamental-breach` — 指导案例 107 号 / 裁判理由
- `case-company-a-venue-assignment` — 某甲公司案 / 裁判理由
- `case-shanghai-property-exclusive-venue` — 上海嘉某置业案 / 裁判理由
- `guiding-2-settlement-execution` — 指导案例 2 号 / 裁判要点

### 合同模板（10）

- `template-industrial-inspection` — 工业品买卖合同第十条
- `template-industrial-dispute` — 工业品买卖合同第十六条
- `template-presale-payment` — 共有产权保障住房预售合同第七条
- `template-industrial-packaging` — 工业品买卖合同第四条
- `template-industrial-ownership` — 工业品买卖合同第七条
- `template-industrial-settlement` — 工业品买卖合同第十二条
- `template-industrial-guarantee` — 工业品买卖合同第十三条
- `template-presale-late-payment` — 共有产权保障住房预售合同第八条
- `template-presale-delivery` — 共有产权保障住房预售合同第九条
- `template-presale-handover-materials` — 共有产权保障住房预售合同验收交付材料条款

## 已核对、可维持的无答案题（14）

- `no-answer-moon-mining`
- `no-answer-patent-invalidation`
- `no-answer-income-tax`
- `no-answer-medical-malpractice`
- `no-answer-trademark-renewal`
- `no-answer-labor-arbitration`
- `no-answer-consumer-return`
- `no-answer-company-equity-transfer`
- `no-answer-bankruptcy-claim`
- `no-answer-administrative-reconsideration`
- `no-answer-securities-insider`
- `no-answer-trademark-license`
- `no-answer-patent-infringement`

这些题即使可能与民法典的一般原则有弱关联，当前知识库并不含回答其**专门法问题**所需的直接、可靠依据，因此仍应被作为拒答评测题。

## 补充依据的边界说明

以下补充标签不是核心错误，但应明确其适用范围：

- `cc-584-loss-compensation` 的合同编通则解释第六十条只适用于合同解除后已实施替代交易的损失计算；它可保留为补充依据，但不应被表述为所有违约损失计算的必经依据。
- `cc-585-liquidated-damages` 的合同编通则解释第六十五条主要解释“过分高于损失”的减额判断；可作为问题中“过高”部分的补充，不覆盖“低于损失时增加”的部分。
- `interpretation-65-reduce-liquidated-damages` 的第五百八十五条可保留为违约金调整的基础性补充；第六十五条所明示的损失基准则是第五百八十四条。

## 后续动作

在你确认后，应一次性修改上述 8 项数据契约，并执行：

1. 活动切片标签映射校验；
2. 开发集 49 题重新评测与拒答门槛重新校准；
3. 仅在开发集配置固定后，才运行一次 holdout 验收。
