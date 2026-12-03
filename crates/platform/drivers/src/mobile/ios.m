// Native OS adapter only. No Runtime, package or domain state is accessible here.
#import <UIKit/UIKit.h>
#import <AVFAudio/AVFAudio.h>
#include <stdint.h>
#include <string.h>

typedef struct { int32_t kind; uint32_t length; uint64_t generation; uint8_t text[4096]; } AIGameMobileEvent;
static AIGameMobileEvent events[64];
static unsigned first=0, count=0;
static BOOL overflow=NO, textEnabled=NO;
static uint64_t textGeneration=0;
static NSMutableArray *observers;
static void emit(int kind, NSString *text) {
    NSCAssert([NSThread isMainThread], @"Mobile callbacks must run on the UI thread");
    NSData *bytes=[(text ?: @"") dataUsingEncoding:NSUTF8StringEncoding];
    if(count==64 || bytes.length>4096) { overflow=YES;return; }
    AIGameMobileEvent *e=&events[(first+count)%64];
    e->kind=kind;e->generation=textGeneration;e->length=(uint32_t)bytes.length;
    if(bytes.length)memcpy(e->text,bytes.bytes,bytes.length);
    count++;
}
@interface AIGameTextField : UITextField
@end
@implementation AIGameTextField
- (void)deleteBackward {
    if(self.text.length==0)emit(7,nil);
    else [super deleteBackward];
}
- (void)changed {
    if(!textEnabled)return;
    UITextRange *marked=self.markedTextRange;
    if(marked)emit(5,[self textInRange:marked]);
    else if(self.text.length) { emit(6,self.text);self.text=@""; }
    else emit(5,@"");
}
- (void)ended { emit(9,nil); }
@end
static AIGameTextField *field;

void aigame_mobile_install(void) {
    NSCAssert([NSThread isMainThread], @"Mobile startup must run on the UI thread");
    if(observers)return;
    observers=[NSMutableArray new];
    NSNotificationCenter *center=NSNotificationCenter.defaultCenter;
    [observers addObject:[center addObserverForName:UIApplicationDidEnterBackgroundNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *n){emit(2,nil);}]];
    [observers addObject:[center addObserverForName:UIApplicationWillEnterForegroundNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *n){emit(1,nil);}]];
    [observers addObject:[center addObserverForName:AVAudioSessionInterruptionNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *n){
        NSUInteger type=[n.userInfo[AVAudioSessionInterruptionTypeKey] unsignedIntegerValue];
        if(type==AVAudioSessionInterruptionTypeBegan)emit(3,nil);
        else if(([n.userInfo[AVAudioSessionInterruptionOptionKey] unsignedIntegerValue]&AVAudioSessionInterruptionOptionShouldResume)!=0)emit(4,nil);
    }]];
}
int aigame_mobile_poll(AIGameMobileEvent *out) {
    NSCAssert([NSThread isMainThread], @"Mobile polling must run on the UI thread");
    if(overflow)return -1;
    if(!count)return 0;
    memcpy(out,&events[first],sizeof(*out));first=(first+1)%64;count--;return 1;
}
void aigame_mobile_ime(int enabled, uint64_t generation) {
    NSCAssert([NSThread isMainThread], @"IME belongs to the UI thread");
    if(textEnabled==(enabled!=0) && textGeneration==generation)return;
    textGeneration=generation;textEnabled=enabled!=0;
    if(!enabled) { [field resignFirstResponder];field.text=@"";return; }
    UIWindow *window=nil;
    for(UIWindow *candidate in UIApplication.sharedApplication.windows)if(candidate.isKeyWindow){window=candidate;break;}
    if(!window) { overflow=YES;return; }
    if(!field) {
        field=[[AIGameTextField alloc]initWithFrame:CGRectMake(-2,-2,1,1)];
        field.autocorrectionType=UITextAutocorrectionTypeNo;
        field.autocapitalizationType=UITextAutocapitalizationTypeNone;
        [field addTarget:field action:@selector(changed) forControlEvents:UIControlEventEditingChanged];
        [field addTarget:field action:@selector(ended) forControlEvents:UIControlEventEditingDidEnd];
    }
    if(field.superview!=window)[window addSubview:field];
    if([field becomeFirstResponder])emit(8,nil);
}
int aigame_mobile_audio(int enabled) {
    NSError *error=nil;
    AVAudioSession *session=AVAudioSession.sharedInstance;
    if(enabled && ![session setCategory:AVAudioSessionCategoryPlayback mode:AVAudioSessionModeDefault options:0 error:&error])return 0;
    return [session setActive:enabled!=0 withOptions:enabled?0:AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation error:&error]?1:0;
}
void aigame_mobile_retire(void) {
    NSCAssert([NSThread isMainThread], @"Mobile retirement must run on the UI thread");
    textEnabled=NO;[field resignFirstResponder];[field removeFromSuperview];field=nil;
    for(id observer in observers)[NSNotificationCenter.defaultCenter removeObserver:observer];
    observers=nil;count=0;first=0;
}
