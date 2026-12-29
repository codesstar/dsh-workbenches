// Run only as a child of the preview after DSH has approved a normal quit.
// The signed download is already staged on the same volume as the running app.
#import <AppKit/AppKit.h>
#import <Security/Security.h>
#include <sys/stat.h>
#include <unistd.h>
#include <signal.h>
#include <stdio.h>

static NSString *const bundleID = @"io.github.codesstar.dsh-desktop-preview";

static BOOL directory(NSString *path) {
    struct stat st;
    return lstat(path.fileSystemRepresentation, &st) == 0 && S_ISDIR(st.st_mode) && st.st_uid == geteuid();
}

static BOOL matches(NSString *path, NSString *hash) {
    if (!directory(path) || hash.length != 40 ||
        [hash rangeOfCharacterFromSet:[NSCharacterSet characterSetWithCharactersInString:@"0123456789abcdef"].invertedSet].location != NSNotFound) return NO;
    NSString *rule = [NSString stringWithFormat:@"identifier \"%@\" and cdhash H\"%@\"", bundleID,hash];
    SecRequirementRef requirement = NULL;
    SecStaticCodeRef code = NULL;
    BOOL ok = SecRequirementCreateWithString((__bridge CFStringRef)rule,kSecCSDefaultFlags,&requirement) == errSecSuccess &&
        SecStaticCodeCreateWithPath((__bridge CFURLRef)[NSURL fileURLWithPath:path],kSecCSDefaultFlags,&code) == errSecSuccess &&
        SecStaticCodeCheckValidity(code,kSecCSStrictValidate|kSecCSCheckNestedCode,requirement) == errSecSuccess;
    if (code) CFRelease(code);
    if (requirement) CFRelease(requirement);
    return ok;
}

static BOOL swap(NSString *old, NSString *next) {
    return renamex_np(old.fileSystemRepresentation,next.fileSystemRepresentation,RENAME_SWAP)==0;
}

// Let Launch Services check and open the app. Do not remove quarantine flags.
static NSRunningApplication *launch(NSString *path, NSString *receipt) {
    NSWorkspaceOpenConfiguration *config = NSWorkspaceOpenConfiguration.configuration;
    config.createsNewApplicationInstance = YES;
    NSMutableDictionary *env = [NSMutableDictionary dictionary];
    if (receipt) env[@"DSH_PREVIEW_RECEIPT"] = receipt;
    // Only the integration driver sets a disposable profile.
    if ([NSProcessInfo.processInfo.environment[@"DSH_DEV_PROFILE"] hasPrefix:@"dsh-virtual-qa-"]) {
        for (NSString *key in @[@"DSH_DEV_PROFILE",@"DSH_DEV_MOBILE_PORT",@"CFFIXED_USER_HOME",@"TMPDIR"]) {
            NSString *value = NSProcessInfo.processInfo.environment[key];
            if (value) env[key] = value;
        }
    }
    config.environment = env;
    __block NSRunningApplication *running = nil;
    __block BOOL done = NO;
    [NSWorkspace.sharedWorkspace openApplicationAtURL:[NSURL fileURLWithPath:path] configuration:config
                                    completionHandler:^(NSRunningApplication *app,NSError *error){
        running = app;
        done = YES;
    }];
    while (!done) [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.15]];
    return running;
}

int main(int argc,const char *argv[]) {
    @autoreleasepool {
        if (argc != 6) return 2;
        pid_t parent = atoi(argv[1]);
        NSString *old = @(argv[2]), *stage = @(argv[3]), *before = @(argv[4]), *after = @(argv[5]);
        NSString *next = [stage stringByAppendingPathComponent:@"DSH Desktop Preview.app"];
        if (parent<=1 || ![old.stringByDeletingLastPathComponent isEqual:stage.stringByDeletingLastPathComponent] ||
            ![stage.lastPathComponent hasPrefix:@".dsh-preview-"] || ![old.pathExtension isEqual:@"app"] ||
            !directory(stage) || ![old isEqual:old.stringByResolvingSymlinksInPath] ||
            ![stage isEqual:stage.stringByResolvingSymlinksInPath]) return 3;
        // Nothing is renamed while a session, database or task may still be open.
        for (int i=0;i<1200 && kill(parent,0)==0;i++) usleep(100000);
        if (kill(parent,0)==0 || errno!=ESRCH) return 4;
        NSFileManager *fm = NSFileManager.defaultManager;
        if (!matches(old,before) || !matches(next,after) || !swap(old,next)) {
            if (matches(old,before)) launch(old,nil);
            return 5;
        }
        NSString *receipt = [stage stringByAppendingPathComponent:@"ready"];
        NSRunningApplication *running = launch(old,stage.lastPathComponent);
        for (int i=0;i<600 && running && !running.terminated;i++) {
            if ([fm fileExistsAtPath:receipt]) {
                // This is now the previous version. Delete it only after the
                // replacement's renderer has requested its initial state.
                if (directory(stage) && matches(next,before)) {
                    [fm removeItemAtPath:next error:NULL];
                    unlink(receipt.fileSystemRepresentation);
                    rmdir(stage.fileSystemRepresentation);
                }
                return 0;
            }
            [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.15]];
        }
        // Never replace a process that is still starting, e.g. at an OS prompt.
        if (running && !running.terminated) return 6;
        if (matches(old,after) && matches(next,before) && swap(old,next)) {
            launch(old,nil);
            return 7;
        }
        return 8;
    }
}
