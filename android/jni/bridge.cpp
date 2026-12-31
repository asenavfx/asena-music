// Starts Node.js (libnode.so from nodejs-mobile) on the calling thread; returns when Node exits.
#include <jni.h>
#include <stdlib.h>
#include <string.h>
namespace node { int Start(int argc, char* argv[]); }

extern "C" JNIEXPORT jint JNICALL Java_app_asena_music_NodeRunner_start(JNIEnv* env, jclass, jobjectArray args) {
  int argc = env->GetArrayLength(args), size = 0;
  for (int i = 0; i < argc; i++) { jstring s = (jstring) env->GetObjectArrayElement(args, i); size += env->GetStringUTFLength(s) + 1; }
  // libuv wants every argument in one block of memory
  char* block = (char*) calloc(size, 1); char** argv = (char**) calloc(argc + 1, sizeof(char*)); char* at = block;
  for (int i = 0; i < argc; i++) {
    jstring s = (jstring) env->GetObjectArrayElement(args, i);
    const char* c = env->GetStringUTFChars(s, 0); size_t n = strlen(c);
    memcpy(at, c, n); argv[i] = at; at += n + 1; env->ReleaseStringUTFChars(s, c);
  }
  return node::Start(argc, argv);
}
