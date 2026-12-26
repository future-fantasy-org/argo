import javax.inject.Inject
import org.gradle.process.ExecOperations

plugins {
  alias(libs.plugins.android.application)
  alias(libs.plugins.compose.compiler)
  alias(libs.plugins.kotlin.serialization)
}

/**
 * Headless WebView payload: `@futurefantasy/argo-host-embedded` is bundled into every APK so the
 * app runs its own DSH runtime with no gateway (产品设计/07 §4.3, Android route A).
 * Needs Node 24 and `npm ci` in runtime/. Override the executable with `-PargoNode=/path/to/node`.
 */
abstract class BundleEmbeddedRuntime @Inject constructor(private val exec: ExecOperations) : DefaultTask() {
  @get:OutputDirectory
  abstract val outputDir: DirectoryProperty

  @get:InputDirectory
  @get:PathSensitive(PathSensitivity.RELATIVE)
  abstract val runtimeSrc: DirectoryProperty

  @get:InputFiles
  @get:PathSensitive(PathSensitivity.RELATIVE)
  abstract val runtimeBuildFiles: ConfigurableFileCollection

  @get:InputFile
  abstract val stageScript: RegularFileProperty

  @get:Input
  abstract val nodeExecutable: Property<String>

  @TaskAction
  fun stage() {
    exec.exec {
      commandLine(nodeExecutable.get(), stageScript.get().asFile.absolutePath, outputDir.get().asFile.absolutePath)
    }
  }
}

val bundleEmbeddedRuntime = tasks.register<BundleEmbeddedRuntime>("bundleEmbeddedRuntime") {
  group = "build"
  description = "Bundles runtime/src/host-embedded into assets/argo/argo-embedded.js."
  outputDir.set(layout.buildDirectory.dir("generated/embeddedRuntime/assets"))
  runtimeSrc.set(rootProject.layout.projectDirectory.dir("../runtime/src"))
  runtimeBuildFiles.from(
    rootProject.file("../runtime/package.json"),
    rootProject.file("../runtime/package-lock.json"),
    rootProject.file("../runtime/scripts/build-embedded.mjs"),
  )
  stageScript.set(rootProject.file("scripts/stage-embedded-runtime.mjs"))
  nodeExecutable.set((project.findProperty("argoNode") as String?) ?: "node")
}

// index.html and bootstrap.js are static assets in src/main/assets; only the kernel bundle is generated.
androidComponents {
  onVariants(selector().all()) {
    it.sources.assets?.addGeneratedSourceDirectory(bundleEmbeddedRuntime) { task -> task.outputDir }
  }
}

android {
  namespace = "com.futurefantasy.argo"
  compileSdk = 36
  defaultConfig {
    applicationId = "com.futurefantasy.argo"
    minSdk = 26
    targetSdk = 36
    versionCode = (project.findProperty("argoVersionCode") as String?)?.toIntOrNull() ?: 1
    versionName = (project.findProperty("argoVersionName") as String?) ?: "0.2.0"
    testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
  }

  // Only package the offline mobile demo for tests, never in production builds.
  sourceSets["test"].resources.directories.add("../../runtime/fixtures/mobile")
  sourceSets["androidTest"].resources.directories.add("../../runtime/fixtures/mobile")

  buildTypes {
    release {
      isMinifyEnabled = false
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
    }
  }
  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }
  buildFeatures {
    compose = true
    aidl = false
    buildConfig = false
    shaders = false
  }

  packaging {
    resources {
      excludes += "/META-INF/{AL2.0,LGPL2.1}"
    }
  }
}

kotlin {
  jvmToolchain(17)
}

dependencies {
  val composeBom = platform(libs.androidx.compose.bom)
  implementation(composeBom)
  androidTestImplementation(composeBom)

  // Core Android dependencies
  implementation(libs.androidx.core.ktx)
  implementation(libs.androidx.lifecycle.runtime.ktx)
  implementation(libs.androidx.activity.compose)

  // Arch Components
  implementation(libs.androidx.lifecycle.runtime.compose)
  implementation(libs.androidx.lifecycle.viewmodel.compose)
  implementation(libs.gson)
  // Headless WebView host for the embedded runtime (asset loader + WebMessagePort)
  implementation(libs.androidx.webkit)

  // Compose
  implementation(libs.androidx.compose.ui)
  implementation(libs.androidx.compose.ui.tooling.preview)
  implementation(libs.androidx.compose.material3)
  // Tooling
  debugImplementation(libs.androidx.compose.ui.tooling)
  // Instrumented tests
  androidTestImplementation(libs.androidx.compose.ui.test.junit4)
  debugImplementation(libs.androidx.compose.ui.test.manifest)

  // Local tests: jUnit, coroutines, Android runner
  testImplementation(libs.junit)
  testImplementation(libs.kotlinx.coroutines.test)

  // Instrumented tests: jUnit rules and runners
  androidTestImplementation(libs.androidx.test.core)
  androidTestImplementation(libs.androidx.test.ext.junit)
  androidTestImplementation(libs.androidx.test.runner)
  androidTestImplementation(libs.androidx.test.espresso.core)

  // Navigation
  implementation(libs.androidx.navigation3.ui)
  implementation(libs.androidx.navigation3.runtime)
  implementation(libs.androidx.lifecycle.viewmodel.navigation3)
}
