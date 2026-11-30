---
title: 讲好Spring Boot自动配置：从一个main方法凭什么就能跑讲起
date: 2026-11-30
time: "23:10"
category: 底层原理
summary: 不从"约定优于配置"这句口号讲起，从一个小白真会纳闷的问题切入——只写了一个带 main 方法的空类，没配 Servlet、没配数据源，服务怎么就起来了？讲清自动配置是基于你加进来的 jar 依赖做的推断、靠一份 imports 清单找到候选配置类、用三个条件注解决定生不生效、以及你一动手它就退让，最后用 --debug 和 exclude 把这套机制变成可排查的工具。
tags: Spring Boot, 自动配置, auto-configuration, starter, jar依赖, classpath, @SpringBootApplication, @EnableAutoConfiguration, @AutoConfiguration, 条件注解, @ConditionalOnClass, @ConditionalOnProperty, @ConditionalOnMissingBean, imports清单, spring.factories, non-invasive, 退让, WebMvcAutoConfiguration, DispatcherServlet, debug, conditions report, exclude
embed: embed/spring-autoconfig-storyline.html
embed-title: 讲好Spring Boot自动配置 · 五张图走完一个main方法到三道条件关
embed-label: 五步叙事 / jar依赖 / imports清单 / 三道条件关 / debug与退让（可缩放可拖拽）
embed-height: 1640
---

# 讲好Spring Boot自动配置：从一个main方法凭什么就能跑讲起

第一次用 Spring Boot 的人，多半都愣过一下。

你没写 web.xml，没配 DispatcherServlet，没连数据源，甚至没启动外部的 Tomcat。你只写了一个带 `main` 方法的空类，点一下运行——控制台刷刷几行日志，一个 Web 服务就这么起来了，浏览器访问 `localhost:8080` 真的有响应。

这跟学 Spring 时的印象完全对不上。以前要先搭一堆 XML，把每个 bean 亲手装配进去，少配一个就报一堆错。现在什么都没配，它反而自己跑起来了。

**它到底怎么知道你要什么？** 这是理解自动配置最好的入口。不是从"约定优于配置"这句口号开始，而是从你手上这段代码开始。

## 一、先抛一个小白真会问的问题

把那个空类摆出来看：

```java
@SpringBootApplication
public class MyApplication {
    public static void main(String[] args) {
        SpringApplication.run(MyApplication.class, args);
    }
}
```

就这些。没有一行配置。但服务起来了，还自带了一个 8080 端口的 Web 容器。

问题来了：**这些 bean 是谁装配进去的？** 总不能是凭空冒出来的。答案藏在一个你可能没注意的地方——你看不见它们，是因为**装配它们的代码不在你的项目里，在依赖的 jar 包里**。

Spring Boot 把"常见场景该配哪些 bean"这件事，提前写好了，打包进 jar。你加哪个 starter，就把哪一份"答案"带进项目。你没感知到它，是因为你没写那部分代码——但它在。

所以整篇文章就挂在一个问题上：**一个外部 jar 里的配置，凭什么能作用到我的项目？它又凭什么知道该不该生效？**

（见图 1）**怎么看这张图**：左边一栏是"以前"，一张密密麻麻的清单上列着「web.xml」「DispatcherServlet」「数据源配置」，下面标着「每样都得自己写」；右边一栏是"现在"，只有一个 `main` 方法的小框，旁边挂着「一个空类，服务就起来了」。中间一个醒目的问号写着「谁把这些 bean 装进去的？」，底部答案是「装配代码不在你的项目里，在依赖的 jar 包里」。**图上看不出的关键一点：你以为的"什么都没配"，其实是"别人替你配好了"。** 配置没有消失，只是从你的项目搬到了依赖里——理解这一点，后面全通。

## 二、先看官方怎么定义它

Spring Boot 官方参考文档对自动配置的定义很短，但每个词都有用：

> Spring Boot auto-configuration attempts to automatically configure your Spring application based on the jar dependencies that you have added.

翻成大白话：**它根据你加进来的 jar 依赖，试着自动配置你的应用。** 关键词是 **based on the jar dependencies**——这句定义强调的是"配什么"由你加进来的 jar 决定，判断的起点是**你的 classpath 上有什么类**；至于具体生不生效，还要看后面的配置项和容器里已有的 bean。

官方紧接着举了个例子，特别好懂：如果 HSQLDB 在你的 classpath 上，而你**没有手动配置任何数据库连接 bean**，那么 Spring Boot 就自动帮你配一个内存数据库。

这句话把机制说透了。它做了两个判断：第一，jar 里有没有 HSQLDB 这个类；第二，你自己有没有配数据源。两个都满足，它才动手。注意第二个判断——**你配了，它就不配了**。这个"退让"是整套设计的灵魂，后面第三节会专门讲。

那这个"自动"要不要主动打开？要。官方文档说，你需要在某个 `@Configuration` 类上加上 `@EnableAutoConfiguration` 或者 `@SpringBootApplication` 来 opt-in（选择启用）。而 `@SpringBootApplication` 本身就包含了 `@EnableAutoConfiguration`——所以你写那一个注解，开关就已经打开了。官方还特意提醒：**这两个注解只加一个就行**，别两个都加。

（见图 2）**怎么看这张图**：最上面一行是官方那句定义的中文版，写着「根据你加进来的 jar 依赖，试着自动配置你的应用」。中间两条并列的判断框：第一条标着「判断一：classpath 上有 HSQLDB 吗？」；第二条标着「判断二：你自己配了数据源吗？」。两条线汇到下面的结果框「两个都满足 → 自动配一个内存数据库」。右侧单独挂一个小框写着「你配了 → 它就不配了」，标注「退让是设计的灵魂」。**图上看不出的关键一点：它读的是 classpath，不是你的想法。** 你"打算"用什么没用，你"加进来"了什么才算数——所以 starter Dependency 加错了，自动配置就会往错误的方向使劲。

## 三、题眼：三道关决定它生不生效

前面说了"配置代码在 jar 里"，但还有两个问题没答：**它怎么找到那些配置类？找到后又怎么决定用不用？** 这一节是整篇的题眼。

**第一关：从哪找到候选配置类？答案是一份清单。**

Spring Boot 会去每一个 jar 里找这个文件：`META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`。官方原文说得很直白——Spring Boot checks for the presence of a META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports file within your published jar，文件里**一行写一个配置类的全名**。

那些配置类本身也不特殊，只是打了一个 `@AutoConfiguration` 注解。官方文档说这个注解本身被 `@Configuration` 标注，所以自动配置类就是标准的配置类，只不过按规矩**只能靠这份清单被加载**，而且**不应该被组件扫描扫到**。这句话很关键——它不是靠 `@ComponentScan` 扫出来的，是照着名单点名的。

> 小提示：如果你翻的是老教程，会看到 `spring.factories` 这个文件。那是旧版的登记方式，现在官方文档里讲的是 `AutoConfiguration.imports`。看教程时留意它针对的版本，别把两套写法混在一起。

**第二关：条件满足吗？答案是一组条件注解。**

光有清单还不够——总不能所有配置类都无脑生效。官方文档说，自动配置类上几乎总带一个或多个 `@Conditional` 注解，用来约束"什么时候适用"，最常用的两个就是 `@ConditionalOnClass` 和 `@ConditionalOnMissingBean`。还有 `@ConditionalOnProperty`，按配置项开关决定。

三个我们逐个认：
- **`@ConditionalOnClass`**：classpath 上有这个类，才生效。你没加那个 starter，相关类就不在，配置自然跳过。
- **`@ConditionalOnProperty`**：配置里有对应属性、且值不是 `false`，才生效。这就是那些 `xxx.enabled=true` 开关的原理。
- **`@ConditionalOnMissingBean`**：容器里还没有这类 bean，才生效。这一条管的就是"退让"。

**第三关：你自己动手了吗？答案还是 `@ConditionalOnMissingBean`。**

官方文档对 `@ConditionalOnMissingBean` 的定义是：only matches when no beans meeting the specified requirements are already contained in the BeanFactory——**只有容器里还没有满足条件的 bean 时，才匹配**。

官方还给了那段最经典的样例：一个自动配置类里，`@ConditionalOnMissingBean` 加在一个返回 `MyService` 的 `@Bean` 方法上。意思是：**如果容器里还没有 `MyService` 这个 bean，我就造一个；你已经造了，我就跳过。**

这就是"non-invasive（非侵入）"的全部含义。官方参考文档原话：Auto-configuration is non-invasive. At any point, you can start to define your own configuration to replace specific parts of the auto-configuration.——**你随时可以定义自己的配置，去替换自动配置的某一部分。** 文档还举了例子：你一旦定义自己的 `DataSource` bean，默认的嵌入式数据库支持就会 **backs away（退让）**。

一句话把三关串起来：**清单负责"有哪些候选"，条件注解负责"该不该上"，`@ConditionalOnMissingBean` 负责"你没上我才上"。** 记住这条链，自动配置就不再是黑箱。

（见图 3）**怎么看这张图**：图分三层。最上层三个蓝框是来源链——「你加的 starter」带进来一批 jar 依赖，箭头指向「@SpringBootApplication」打开自动配置开关，再指向「imports 清单」一行一个配置类名。中间三个黄框是三道关：「@ConditionalOnClass」下标着「jar 里有这个类吗」，「@ConditionalOnProperty」下标着「配置开关打开了吗」，「@ConditionalOnMissingBean」下标着「你自己定义了吗」。下层两个结果框：「条件满足 → 装配 Bean」和「自己定义了 → 退让」。**图上看不出的关键一点：第三关是专门给你留的后门。** 前两关问的是"环境允不允许"，第三关问的是"你还需不需要我"——它把最终决定权留给了你，这不是巧合，是刻意的设计。

## 四、用一条真链路走通

抽象讲完了，走一条真实的链路，看看这三关怎么依次落地。就用最常见的 Web 场景。

你加了 `spring-boot-starter-web`。这个 starter 本身没多少代码，它的作用是**把一批 jar 依赖带进来**——其中就有 Spring MVC 和嵌入式 Tomcat 相关的类。

然后三关依次过：

1. **清单关**：那些 Web 相关的自动配置类（比如 `WebMvcAutoConfiguration`）的名字，写在某个 jar 的 `imports` 清单里。Spring Boot 照名单把它们读进来。
2. **条件关**：classpath 上有 Spring MVC、嵌入式容器相关的类，`@ConditionalOnClass` 满足；你没写相关的关闭开关，`@ConditionalOnProperty` 也满足。
3. **退让关**：容器里还没有 `DispatcherServlet` 这个 bean，`@ConditionalOnMissingBean` 满足——于是由专门的自动配置类替你装配一个。

结果就是：你一行配置没写，但清单里有候选、条件都满足、你也没自己动手，所以 Servlet、Web 容器这些都替你装好了，8080 就这么起来了。

反过来，如果哪天你想自己控制 `DispatcherServlet`，只要往容器里放一个你自己的 bean，`@ConditionalOnMissingBean` 立刻不满足，自动配置就退让——**你写的那个生效，它写的那个不生效**。没有冲突，没有覆盖，因为它在动手之前先看了你有没有动手。

（见图 4）**怎么看这张图**：图是一条从左到右的链路。起点是「spring-boot-starter-web」，写着「带进来 Spring MVC + 嵌入式 Tomcat 的 jar」。接着三个依次点亮的关卡：「清单关：照名单读到 WebMvcAutoConfiguration」「条件关：类在 + 开关没关」「退让关：容器里还没有 DispatcherServlet」。终点是「装配 DispatcherServlet 等 bean → 8080 起来了」。图的下方有一条反向虚线，从「你自己定义了 DispatcherServlet」指回第三关，标着「条件不满足 → 自动配置退让」。**图上看不出的关键一点：starter 和自动配置是两件事，别混成一件事。** starter 负责"带进来哪些 jar"，自动配置负责"jar 来了之后配哪些 bean"——一个管依赖，一个管装配，是分工不是同义词。

## 五、把它变成可排查的工具，然后收口

知道机制还不够，关键是要能用它排查问题。两个官方给的手段。

**第一，看它到底配了什么、为什么配——加 `--debug`。** 官方文档说：用 `--debug` 开关启动应用，会为一组核心日志打开 debug 日志，并把一份 **conditions report（条件评估报告）** 打印到控制台。这份报告会告诉你哪些自动配置生效了、哪些没生效、卡在哪个条件上。以后遇到"我明明加了依赖，怎么没自动配"，第一件事就是加 `--debug` 看报告，而不是到处搜。

**第二，不想要某个自动配置——把它排除掉。** 官方文档给了三种方式：`@SpringBootApplication(exclude = {XxxAutoConfiguration.class})` 按类排除；如果那个类不在 classpath 上，用 `excludeName` 写全限定名；或者用 `spring.autoconfigure.exclude` 配置项排除。文档还特别提醒一句：自动配置类虽然都是 `public`，但**只有类名算公开 API**（用来排除用），类里面的嵌套配置类和 bean 方法都是内部实现，不建议直接用。

最后收个口。自动配置不是魔法，是一套可以推理的机制：**你加进来的 jar 决定有哪些候选，一份清单把它们登记进来，条件注解决定谁生效，而 `@ConditionalOnMissingBean` 把最终决定权留给你。**

（见图 5）**怎么看这张图**：图分上下两半。上半是收口链——「jar 依赖」连到「imports 清单」，再连到「三道条件关」，最后连到「装配 bean」，下方标着「清单定候选，条件定生死，你说了算」。下半是三张排查卡：左边写着「--debug」标着「打印条件评估报告，看谁生效、卡在哪」；中间写着「exclude」标着「不想要哪个配置，就按类排除」；右边写着「spring.autoconfigure.exclude」标着「用配置项排除」。**图上看不出的关键一点：会排查比会配置更重要。** 自动配置的东西多了，出问题时最怕的是"不知道它偷偷做了什么"——`--debug` 那份报告就是把黑箱打开的钥匙。

## 一句话收口

**Spring Boot 自动配置不是"魔法般地什么都没配"，而是"别人把常见场景的答案写好放进 jar，你加依赖就是选答案，你想改随时能覆盖"。**

判断题出错时，别急着怀疑自己配置错了，也别把自动配置当玄学——加 `--debug` 看条件报告，照着三道关一关关对，答案都在日志里。

## 术语小抄

- **自动配置（auto-configuration）**：Spring Boot 根据你加进来的 jar 依赖，自动装配 bean 的机制；需要 `@EnableAutoConfiguration` 或 `@SpringBootApplication` 开启。
- **starter**：一组依赖的集合，作用是把某个场景需要的 jar 带进项目；它管依赖，不管装配。
- **jar 依赖 / classpath**：自动配置的判断依据——它看你 classpath 上有什么类，而不是你的意图。
- **@SpringBootApplication**：常用入口注解，本身包含 `@EnableAutoConfiguration`；官方建议只用一个，别和 `@EnableAutoConfiguration` 重复加。
- **@EnableAutoConfiguration**：打开自动配置开关的注解。
- **@AutoConfiguration**：打在自动配置类上的注解，本身被 `@Configuration` 标注。
- **条件注解（@Conditional）**：约束自动配置何时生效的注解，常用的有 `@ConditionalOnClass`、`@ConditionalOnProperty`、`@ConditionalOnMissingBean`。
- **@ConditionalOnClass**：classpath 上有指定类时才生效。
- **@ConditionalOnProperty**：配置项存在且不为 `false` 时才生效，是 `xxx.enabled` 开关的原理。
- **@ConditionalOnMissingBean**：容器里还没有满足条件的 bean 时才生效，是"退让"的实现。
- **imports 清单**：`META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`，一行一个配置类名，自动配置类只能靠它加载。
- **spring.factories**：旧版的自动配置登记文件，看老教程时会遇到，与 imports 清单是两套写法。
- **non-invasive（非侵入）**：官方对自动配置的定性——你随时可以定义自己的配置替换它，它不抢你的。
- **退让（backs away）**：你定义了自己的 bean 后，对应的自动配置不再生效。
- **WebMvcAutoConfiguration**：Spring MVC 的自动配置类，Web 场景下会被 imports 清单加载。
- **DispatcherServlet**：Spring MVC 的前端控制器，自动配置会在你没有时替你装配一个。
- **--debug / conditions report**：启动参数与它打印的条件评估报告，用来看哪些自动配置生效、哪些没生效及原因。
- **exclude / spring.autoconfigure.exclude**：按类或按配置项排除不需要的自动配置。

## 权威出处

以下引文均出自 Spring Boot 当前参考文档与 API 文档（4.x 系列）。自动配置类从 `spring.factories` 迁到 `AutoConfiguration.imports` 有明确版本分界，所以正文提醒看老教程时留意版本。

1. Spring Boot Reference Documentation, Auto-configuration —— "Spring Boot auto-configuration attempts to automatically configure your Spring application based on the jar dependencies that you have added."；HSQLDB 内存数据库的例子；"You need to opt-in to auto-configuration by adding the @EnableAutoConfiguration or @SpringBootApplication annotations"；"Auto-configuration is non-invasive... if you add your own DataSource bean, the default embedded database support backs away."；"start your application with the --debug switch... logs a conditions report"；exclude / excludeName / spring.autoconfigure.exclude 三种排除方式；"the only aspect of the class that is considered public API is the name of the class"。https://docs.spring.io/spring-boot/reference/using/auto-configuration.html
2. Spring Boot Reference Documentation, Creating Your Own Auto-configuration —— "Classes that implement auto-configuration are annotated with @AutoConfiguration. This annotation itself is meta-annotated with @Configuration"；"Auto-configurations must be loaded only by being named in the imports file... never the target of component scanning"；"Spring Boot checks for the presence of a META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports file within your published jar... one class name per line"；"Usually, auto-configuration classes use @ConditionalOnClass and @ConditionalOnMissingBean annotations"；@ConditionalOnProperty 按 Environment 属性匹配的说明。https://docs.spring.io/spring-boot/reference/features/developing-auto-configuration.html
3. Spring Boot API Documentation, @ConditionalOnMissingBean —— "only matches when no beans meeting the specified requirements are already contained in the BeanFactory"；返回类型为 MyService 的 @Bean 方法样例与退让语义。https://docs.spring.io/spring-boot/docs/current/api/org/springframework/boot/autoconfigure/condition/ConditionalOnMissingBean.html
